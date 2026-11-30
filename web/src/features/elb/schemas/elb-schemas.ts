import { z } from "zod";

const arnPattern = (kind: string) => new RegExp(`^arn:aws:elasticloadbalancing:[a-z0-9-]+:\\d{12}:${kind}/[A-Za-z0-9-]+/[0-9a-f]{16}$`);
const LOAD_BALANCER = arnPattern("loadbalancer/(app|net|gwy)");
const TARGET_GROUP = arnPattern("targetgroup");
const LISTENER = /^arn:aws:elasticloadbalancing:[a-z0-9-]+:\d{12}:listener\/(app|net|gwy)\/[A-Za-z0-9-]+\/[0-9a-f]{16}\/[0-9a-f]{16}$/;

const arnQuery = (pattern: RegExp, what: string) => z.object({ arn: z.string({ error: "arn is required" }).regex(pattern, `Not a ${what} ARN`) });

/** ARNs contain "/" and ":", so they travel as ?arn=. */
export const loadBalancerArnSchema = arnQuery(LOAD_BALANCER, "load balancer");
export const targetGroupArnSchema = arnQuery(TARGET_GROUP, "target group");
export const listenerArnSchema = arnQuery(LISTENER, "listener");

const ref = (prefix: string, message: string) => z.string().regex(new RegExp(`^${prefix}-[0-9a-f]{8,17}$`), message);
const vpc = ref("vpc", "Not a VPC ID").optional();
export const loadBalancersQuerySchema = z.object({ vpc });
export const targetGroupsQuerySchema = z.object({ vpc, instance: ref("i", "Not an instance ID").optional() });

/** Load balancer and target group names follow the same rules. */
const nameSchema = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(32, "At most 32 characters")
  .regex(/^[A-Za-z0-9-]+$/, "Use letters, digits and hyphens only")
  .regex(/^[^-](.*[^-])?$/, "Don't start or end with a hyphen");
const portSchema = z.number({ error: "Port: 1–65535" }).int("Port: 1–65535").min(1, "Port: 1–65535").max(65535, "Port: 1–65535");

export const CONTENT_TYPES = ["text/plain", "text/css", "text/html", "application/javascript", "application/json"] as const;

type TActionInput = {
  type: string;
  targetGroups: { arn: string; weight: number }[];
  protocol: string;
  host: string;
  port: string;
  path: string;
  query: string;
  statusCode: string;
  contentType: string;
  body: string;
};

function forwardProblem(a: TActionInput): string | null {
  if (a.targetGroups.length === 0) return "Choose a target group";
  if (a.targetGroups.length > 5) return "At most 5 target groups";
  if (a.targetGroups.some((g) => !TARGET_GROUP.test(g.arn))) return "Choose a target group";
  if (new Set(a.targetGroups.map((g) => g.arn)).size < a.targetGroups.length) return "Choose each target group once";
  if (a.targetGroups.some((g) => !Number.isInteger(g.weight) || g.weight < 0 || g.weight > 999)) return "Weight: 0–999";
  return a.targetGroups.every((g) => g.weight === 0) ? "At least one weight must be above 0" : null;
}

function redirectProblem(a: TActionInput): string | null {
  if (a.statusCode !== "301" && a.statusCode !== "302") return "Choose 301 or 302";
  if (!["#{protocol}", "HTTP", "HTTPS"].includes(a.protocol)) return "Choose HTTP or HTTPS";
  if (a.port !== "#{port}" && !(/^\d{1,5}$/.test(a.port) && Number(a.port) >= 1 && Number(a.port) <= 65535)) return "Port: 1–65535";
  if (!a.host || a.host.length > 128) return "Host: 1–128 characters";
  if (!a.path.startsWith("/") || a.path.length > 128) return "The path starts with / and has at most 128 characters";
  if (a.query.length > 128) return "Query: at most 128 characters";
  const same = a.protocol === "#{protocol}" && a.host === "#{host}" && a.port === "#{port}" && a.path === "/#{path}";
  return same ? "Change the protocol, host, port or path: this redirects to itself" : null;
}

function fixedProblem(a: TActionInput): string | null {
  if (!/^[245]\d\d$/.test(a.statusCode)) return "Status code: 2xx, 4xx or 5xx";
  if (!(CONTENT_TYPES as readonly string[]).includes(a.contentType)) return "Choose a content type";
  return a.body.length > 1024 ? "Body: at most 1024 characters" : null;
}

export function actionProblem(a: TActionInput): string | null {
  if (a.type === "forward") return forwardProblem(a);
  if (a.type === "redirect") return redirectProblem(a);
  if (a.type === "fixed-response") return fixedProblem(a);
  return "Choose an action";
}

/**
 * The URL wouldn't change, so a browser would go round forever. The emulator and the check above only see
 * the parts that are left as they are, not a port that is named.
 */
export const redirectsToItself = (a: TActionInput, listenerPort: number) =>
  a.type === "redirect" &&
  (a.protocol === "#{protocol}" || a.protocol === "HTTP") &&
  (a.port === "#{port}" || Number(a.port) === listenerPort) &&
  a.host === "#{host}" &&
  a.path === "/#{path}";

/** One object for every kind of action; what a kind doesn't use is ignored. */
export const actionSchema = z
  .object({
    type: z.string().default(""),
    targetGroups: z.array(z.object({ arn: z.string().default(""), weight: z.number().default(1) })).default([]),
    protocol: z.string().default("#{protocol}"),
    host: z.string().default("#{host}"),
    port: z.string().default("#{port}"),
    path: z.string().default("/#{path}"),
    query: z.string().default("#{query}"),
    statusCode: z.string().default(""),
    contentType: z.string().default("text/plain"),
    body: z.string().default(""),
  })
  .superRefine((a, ctx) => {
    const message = actionProblem(a);
    if (message) ctx.addIssue({ code: "custom", message });
  });
export type TActionBody = z.output<typeof actionSchema>;

/** A missing action is an empty one, so it is reported like any other wrong action. */
const requiredAction = z.preprocess((value) => value ?? {}, actionSchema);

/** AWS has no other action for TCP. */
export const networkActionMessage = "A network load balancer forwards to one target group";
export const isPlainForward = (a: TActionBody) => a.type === "forward" && a.targetGroups.length === 1;

const balancerType = z.enum(["application", "network"], { error: "Choose a type" });
export const createLoadBalancerSchema = z
  .object({
    name: nameSchema.refine((n) => !n.startsWith("internal-"), "Don't start with internal-"),
    type: balancerType,
    scheme: z.enum(["internet-facing", "internal"], { error: "Choose a scheme" }),
    subnetIds: z.array(ref("subnet", "Choose a subnet")).min(1, "Choose a subnet").max(20, "At most 20 subnets"),
    /** Empty: the VPC's default group. Application load balancers only. */
    securityGroupIds: z.array(ref("sg", "Choose a security group")).max(5, "At most 5 security groups").default([]),
    /** The first listener: HTTP on an application load balancer, TCP on a network one. */
    port: portSchema,
    action: requiredAction,
  })
  .refine((b) => b.type !== "application" || b.subnetIds.length >= 2, { message: "Choose subnets in at least two zones", path: ["subnetIds"] })
  .refine((b) => b.type !== "network" || b.securityGroupIds.length === 0, { message: "Network load balancers are created without security groups here", path: ["securityGroupIds"] })
  .refine((b) => b.type !== "network" || isPlainForward(b.action), { message: networkActionMessage, path: ["action"] });
export type TCreateLoadBalancerBody = z.output<typeof createLoadBalancerSchema>;

export const protectionSchema = z.object({ enabled: z.boolean({ error: "enabled is required" }) });

export const createListenerSchema = z.object({
  loadBalancerArn: z.string({ error: "Choose a load balancer" }).regex(LOAD_BALANCER, "Not a load balancer ARN"),
  port: portSchema,
  action: requiredAction,
});
export type TCreateListenerBody = z.output<typeof createListenerSchema>;
export const updateListenerSchema = createListenerSchema.omit({ loadBalancerArn: true });
export type TUpdateListenerBody = z.output<typeof updateListenerSchema>;

const range = (label: string, min: number, max: number, fallback: number) => {
  const message = `${label}: ${min}–${max}`;
  return z.number({ error: message }).int(message).min(min, message).max(max, message).default(fallback);
};
const MATCHER = /^\d{3}(-\d{3})?(,\d{3}(-\d{3})?)*$/;

const healthCheckFields = {
  checkProtocol: z.enum(["HTTP", "HTTPS", "TCP"], { error: "Choose a protocol" }),
  /** HTTP and HTTPS checks only. */
  path: z.string().max(1024, "At most 1024 characters").regex(/^\/[\x21-\x7e]*$/, "Start with /, without spaces").default("/"),
  matcher: z
    .string()
    .regex(MATCHER, "Enter codes or ranges of codes")
    .refine((m) => (m.match(/\d{3}/g) ?? []).every((code) => Number(code) >= 200 && Number(code) <= 499), "Codes from 200 to 499")
    .default("200"),
  interval: range("Interval", 5, 300, 30),
  timeout: range("Timeout", 2, 120, 5),
  healthyThreshold: range("Successes", 2, 10, 5),
  unhealthyThreshold: range("Failures", 2, 10, 2),
};
type TTimes = { interval: number; timeout: number };
/** Compared only when both make sense on their own, so that one mistake is reported once. */
const timesOk = ({ interval, timeout }: TTimes) => interval < 5 || interval > 300 || timeout < 2 || timeout > 120 || timeout < interval;
const timesError = { message: "The timeout must be shorter than the interval", path: ["timeout"] };

export const healthCheckSchema = z.object(healthCheckFields).refine(timesOk, timesError);
export type THealthCheckBody = z.output<typeof healthCheckSchema>;

export const createTargetGroupSchema = z
  .object({
    name: nameSchema,
    targetType: z.enum(["instance", "ip"], { error: "Choose what the targets are" }),
    protocol: z.enum(["HTTP", "HTTPS", "TCP"], { error: "Choose a protocol" }),
    port: portSchema,
    vpcId: ref("vpc", "Choose a VPC"),
    ...healthCheckFields,
  })
  .refine(timesOk, timesError)
  .refine((g) => g.protocol === "TCP" || g.checkProtocol !== "TCP", { message: "HTTP and HTTPS groups are checked over HTTP or HTTPS", path: ["checkProtocol"] });
export type TCreateTargetGroupValues = z.input<typeof createTargetGroupSchema>;
export type TCreateTargetGroupBody = z.output<typeof createTargetGroupSchema>;

/** Port null: the group's own port. */
export const targetsSchema = z.object({
  targets: z
    .array(z.object({ id: z.string().trim().min(1, "Enter a target").max(64, "Not a target"), port: portSchema.nullable().default(null) }))
    .min(1, "Choose a target")
    .max(100, "At most 100 targets at once"),
});
export type TTargetsBody = z.output<typeof targetsSchema>;
