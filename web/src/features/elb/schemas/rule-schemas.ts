import { z } from "zod";

import { actionSchema } from "./elb-schemas";

const LISTENER = /^arn:aws:elasticloadbalancing:[a-z0-9-]+:\d{12}:listener\/(app|net|gwy)\/[A-Za-z0-9-]+\/[0-9a-f]{16}\/[0-9a-f]{16}$/;
const RULE = /^arn:aws:elasticloadbalancing:[a-z0-9-]+:\d{12}:listener-rule\/(app|net|gwy)\/[A-Za-z0-9-]+\/[0-9a-f]{16}\/[0-9a-f]{16}\/[0-9a-f]{16}$/;

export const ruleArnSchema = z.object({ arn: z.string({ error: "arn is required" }).regex(RULE, "Not a rule ARN") });
export const listenerQuerySchema = z.object({ listener: z.string({ error: "listener is required" }).regex(LISTENER, "Not a listener ARN") });

/** AWS quotas, enforced by the emulator too. */
export const MAX_VALUES = 5;
export const MAX_WILDCARDS = 6;
export const MAX_PRIORITY = 50000;

export type TConditionInput = { field: string; header: string; values: string[] };

/** "key=value", or a value for any key. */
export function splitQuery(text: string): { key: string | null; value: string } {
  const at = text.indexOf("=");
  return at < 0 ? { key: null, value: text } : { key: text.slice(0, at), value: text.slice(at + 1) };
}

function pathProblem(v: string): string | null {
  if (v.length > 128) return "Path: at most 128 characters";
  if (!/^[A-Za-z0-9_\-.$/~"'@:+&*?]+$/.test(v)) return "Path: letters, digits and _ - . $ / ~ \" ' @ : + & * ? only";
  return /^[/*?]/.test(v) ? null : "A path starts with / (or a wildcard), or it never matches";
}

function hostProblem(v: string): string | null {
  if (v.length > 128) return "Host: at most 128 characters";
  if (!/^[A-Za-z0-9.\-*?]+$/.test(v)) return "Host: letters, digits and - . * ? only, without a port";
  return /\.[A-Za-z]+$/.test(v) ? null : "A host has a dot, and only letters after the last one";
}

function queryProblem(v: string): string | null {
  const { key, value } = splitQuery(v);
  if (key === "" || value === "") return "Query: key=value, or a value alone";
  if ((key ?? "").length > 128 || value.length > 128) return "Query: at most 128 characters";
  return /^[\x21-\x7e]+$/.test(v) ? null : "Query: no spaces or special characters, encode them with %";
}

const VALUE_PROBLEM: Record<string, (v: string) => string | null> = {
  "path-pattern": pathProblem,
  "host-header": hostProblem,
  "http-header": (v) => (/^[\x20-\x7e]{1,128}$/.test(v) ? null : "Header value: 1–128 plain characters"),
  "http-request-method": (v) => (/^[A-Z_-]{1,40}$/.test(v) ? null : "Method: capital letters, - and _ only"),
  "query-string": queryProblem,
  "source-ip": (v) => (v !== "255.255.255.255/32" && (z.cidrv4().safeParse(v).success || z.cidrv6().safeParse(v).success) ? null : "Source IP: a range, such as 10.0.0.0/8"),
};

/** What is wrong with one condition, or null. */
export function conditionProblem(c: TConditionInput): string | null {
  const check = VALUE_PROBLEM[c.field];
  if (!check) return "Choose a condition";
  if (c.field === "http-header") {
    if (!/^[!#$%&'+\-.^_`|~0-9A-Za-z]{1,40}$/.test(c.header)) return "Header name: 1–40 letters, digits and hyphens";
    if (c.header.toLowerCase() === "host") return "Use a host condition for the Host header";
  }
  if (c.values.length === 0 || c.values.some((v) => v === "")) return "Enter a value";
  for (const v of c.values) {
    const problem = check(v);
    if (problem) return problem;
  }
  return null;
}

const ONLY_ONCE = ["path-pattern", "host-header", "http-request-method", "source-ip"];
const WITH_WILDCARDS = ["path-pattern", "host-header", "http-header", "query-string"];

/** What is wrong with them together, or null. */
export function conditionsProblem(all: TConditionInput[]): string | null {
  if (all.length === 0) return "Add a condition";
  for (const c of all) {
    const problem = conditionProblem(c);
    if (problem) return problem;
  }
  if (ONLY_ONCE.some((field) => all.filter((c) => c.field === field).length > 1)) return "Path, host, method and source IP can each be used once: put all values in one condition";
  if (all.reduce((n, c) => n + c.values.length, 0) > MAX_VALUES) return `At most ${MAX_VALUES} values in a rule`;
  const text = all.filter((c) => WITH_WILDCARDS.includes(c.field)).flatMap((c) => c.values).join("");
  return (text.match(/[*?]/g) ?? []).length > MAX_WILDCARDS ? `At most ${MAX_WILDCARDS} wildcards (* and ?) in a rule` : null;
}

const conditionSchema = z.object({ field: z.string().default(""), header: z.string().default(""), values: z.array(z.string()).default([]) });
export const conditionsSchema = z
  .array(conditionSchema)
  .default([])
  .superRefine((all, ctx) => {
    const message = conditionsProblem(all);
    if (message) ctx.addIssue({ code: "custom", message });
  });

const PRIORITY = `Priority: 1–${MAX_PRIORITY}`;
const ruleFields = {
  conditions: conditionsSchema,
  /** A missing action is an empty one, so it is reported like any other wrong action. */
  action: z.preprocess((value) => value ?? {}, actionSchema),
};
export const createRuleSchema = z.object({
  listenerArn: z.string({ error: "Choose a listener" }).regex(LISTENER, "Not a listener ARN"),
  /** Null: after the others. */
  priority: z.number({ error: PRIORITY }).int(PRIORITY).min(1, PRIORITY).max(MAX_PRIORITY, PRIORITY).nullable().default(null),
  ...ruleFields,
});
export type TCreateRuleBody = z.output<typeof createRuleSchema>;
export const updateRuleSchema = z.object(ruleFields);
export type TUpdateRuleBody = z.output<typeof updateRuleSchema>;

/** Every rule of the listener except the default one, in the order to try them. */
export const orderSchema = z.object({ order: z.array(z.string().regex(RULE, "Not a rule ARN"), { error: "order is required" }).max(100, "At most 100 rules") });
