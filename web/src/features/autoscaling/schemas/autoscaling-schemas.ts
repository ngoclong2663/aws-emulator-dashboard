import { z } from "zod";

const name = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter a ${what} name`)
    .max(255, "At most 255 characters")
    .regex(/^[^:]+$/, "No colons");
const groupName = name("group");
const policyName = name("policy");
const instanceId = z.string().trim().regex(/^i-[0-9a-f]{8,17}$/, "An instance ID such as i-0123456789abcdef0");
const count = (max: number) => z.number({ error: "Enter a whole number" }).int("Enter a whole number").min(0, "At least 0").max(max, `At most ${max}`);
const flag = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

export const PROCESSES = ["Launch", "Terminate", "AddToLoadBalancer", "AlarmNotification", "AZRebalance", "HealthCheck", "InstanceRefresh", "ReplaceUnhealthy", "ScheduledActions"] as const;
export const ADJUSTMENT_TYPES = ["ChangeInCapacity", "ExactCapacity", "PercentChangeInCapacity"] as const;
export const PREDEFINED = ["ASGAverageCPUUtilization", "ASGAverageNetworkIn", "ASGAverageNetworkOut"] as const;
export const TRANSITIONS = ["autoscaling:EC2_INSTANCE_LAUNCHING", "autoscaling:EC2_INSTANCE_TERMINATING"] as const;
export const HOOK_RESULTS = ["CONTINUE", "ABANDON"] as const;
export const STATS = ["Average", "Sum", "Minimum", "Maximum", "SampleCount"] as const;

export const groupQuerySchema = z.object({ name: groupName });
export const groupDeleteSchema = z.object({ name: groupName, force: flag });

const templateVersion = z
  .string()
  .trim()
  .regex(/^(\$Latest|\$Default|[1-9]\d*)$/, "$Latest, $Default or a version number");

/** `create`: refuse an existing name instead of changing that group. */
export const groupSchema = z
  .object({
    create: z.boolean().default(false),
    name: groupName,
    templateId: z.string().trim().regex(/^lt-[0-9a-f]{8,17}$/, "Pick a launch template"),
    templateVersion: templateVersion.default("$Latest"),
    subnetIds: z.array(z.string().regex(/^subnet-[0-9a-f]{8,17}$/, "A subnet ID")).min(1, "Pick at least one subnet").max(16, "At most 16 subnets"),
    min: count(1000),
    max: count(1000),
    desired: count(1000),
    healthCheckType: z.enum(["EC2", "ELB"]).default("EC2"),
    healthCheckGrace: count(7200).default(300),
    targetGroupArns: z.array(z.string().regex(/^arn:aws[\w-]*:elasticloadbalancing:[a-z0-9-]+:\d{12}:targetgroup\/.+/, "A target group ARN")).max(10, "At most 10 target groups").default([]),
  })
  .superRefine((g, ctx) => {
    if (g.max < g.min) ctx.addIssue({ code: "custom", path: ["max"], message: "At least the minimum" });
    if (g.desired < g.min || g.desired > g.max) ctx.addIssue({ code: "custom", path: ["desired"], message: "Between the minimum and the maximum" });
  });
export type TGroupBody = z.output<typeof groupSchema>;

export const capacitySchema = z.object({ name: groupName, desired: count(1000) });
export type TCapacityBody = z.output<typeof capacitySchema>;

export const processesSchema = z.object({ name: groupName, processes: z.array(z.enum(PROCESSES)).min(1, "Pick at least one process"), suspend: z.boolean() });
export type TProcessesBody = z.output<typeof processesSchema>;

export const refreshSchema = z.object({ name: groupName, minHealthyPercentage: count(100).default(90), warmup: count(3600).optional() });
export type TRefreshBody = z.output<typeof refreshSchema>;

export const healthSchema = z.object({ instanceId, healthy: z.boolean() });
export type THealthBody = z.output<typeof healthSchema>;

export const terminateSchema = z.object({ instanceId, decrement: z.boolean() });
export type TTerminateBody = z.output<typeof terminateSchema>;

export const standbySchema = z.object({ group: groupName, instanceIds: z.array(instanceId).min(1, "Pick an instance").max(20, "At most 20 instances"), enter: z.boolean(), decrement: z.boolean().default(false) });
export type TStandbyBody = z.output<typeof standbySchema>;

export const policyQuerySchema = z.object({ group: groupName, name: policyName });
/** A step policy needs the metric's value and the threshold it is measured from; other policies refuse them. */
export const executePolicySchema = z.object({
  group: groupName,
  policy: policyName,
  honorCooldown: z.boolean().default(false),
  metricValue: z.number({ error: "Enter a number" }).finite("Enter a number").optional(),
  breachThreshold: z.number({ error: "Enter a number" }).finite("Enter a number").optional(),
});
export type TExecutePolicyBody = z.output<typeof executePolicySchema>;

const bound = z.number({ error: "Enter a number" }).finite("Enter a number").nullable();
const stepSchema = z.object({ lower: bound, upper: bound, adjustment: z.number({ error: "Enter a whole number" }).int("Enter a whole number") }).refine((s) => s.lower !== null || s.upper !== null, "Give a lower or an upper bound");
const warmup = count(3600).optional();
const magnitude = z.number().int().min(1, "At least 1").optional();
const dimensions = z
  .array(z.object({ name: z.string().trim().min(1, "Enter a dimension name").max(255, "At most 255 characters"), value: z.string().trim().min(1, "Enter a value").max(1024, "At most 1,024 characters") }))
  .max(30, "At most 30 dimensions")
  .default([]);

export const policySchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("TargetTrackingScaling"),
      group: groupName,
      name: policyName,
      targetValue: z.number({ error: "Enter a number" }).positive("More than 0"),
      predefined: z.enum(PREDEFINED).nullable().default(null),
      custom: z
        .object({ namespace: z.string().trim().min(1, "Enter a namespace").max(255, "At most 255 characters"), name: z.string().trim().min(1, "Enter a metric name").max(255, "At most 255 characters"), stat: z.enum(STATS).default("Average"), dimensions })
        .nullable()
        .default(null),
      disableScaleIn: z.boolean().default(false),
      warmup,
    })
    .refine((p) => (p.predefined === null) !== (p.custom === null), { path: ["predefined"], message: "Pick a predefined metric or give a custom one" }),
  z.object({ type: z.literal("StepScaling"), group: groupName, name: policyName, adjustmentType: z.enum(ADJUSTMENT_TYPES), steps: z.array(stepSchema).min(1, "Add a step").max(20, "At most 20 steps"), minAdjustmentMagnitude: magnitude, warmup }),
  z.object({ type: z.literal("SimpleScaling"), group: groupName, name: policyName, adjustmentType: z.enum(ADJUSTMENT_TYPES), scalingAdjustment: z.number({ error: "Enter a whole number" }).int("Enter a whole number"), minAdjustmentMagnitude: magnitude, cooldown: count(86400).optional() }),
]);
export type TPolicyBody = z.output<typeof policySchema>;

const isoTime = z.iso.datetime({ offset: true, error: "A date and time such as 2026-12-08T09:00:00Z" });

export const scheduledSchema = z
  .object({
    group: groupName,
    name: name("scheduled action"),
    startTime: isoTime.optional(),
    endTime: isoTime.optional(),
    recurrence: z.string().trim().min(9, "Five cron fields, such as 0 9 * * 1-5").max(255, "At most 255 characters").optional(),
    timeZone: z.string().trim().min(1).max(255, "At most 255 characters").optional(),
    min: count(1000).optional(),
    max: count(1000).optional(),
    desired: count(1000).optional(),
  })
  .superRefine((s, ctx) => {
    if (s.min === undefined && s.max === undefined && s.desired === undefined) ctx.addIssue({ code: "custom", path: ["desired"], message: "Give a minimum, a maximum or a desired capacity" });
    if (!s.startTime && !s.recurrence) ctx.addIssue({ code: "custom", path: ["startTime"], message: "Give a start time or a recurrence" });
    if (s.timeZone && !s.recurrence) ctx.addIssue({ code: "custom", path: ["timeZone"], message: "A time zone applies to a recurrence" });
  });
export type TScheduledBody = z.output<typeof scheduledSchema>;
export const scheduledQuerySchema = z.object({ group: groupName, name: name("scheduled action") });

export const hookSchema = z.object({
  group: groupName,
  name: name("hook"),
  transition: z.enum(TRANSITIONS),
  heartbeatTimeout: z.number({ error: "Enter a whole number" }).int("Enter a whole number").min(30, "At least 30 seconds").max(7200, "At most 7,200 seconds").default(3600),
  defaultResult: z.enum(HOOK_RESULTS).default("ABANDON"),
});
export type THookBody = z.output<typeof hookSchema>;
export const hookQuerySchema = z.object({ group: groupName, name: name("hook") });

export const completeHookSchema = z.object({ group: groupName, hook: name("hook"), instanceId, result: z.enum(HOOK_RESULTS) });
export type TCompleteHookBody = z.output<typeof completeHookSchema>;
