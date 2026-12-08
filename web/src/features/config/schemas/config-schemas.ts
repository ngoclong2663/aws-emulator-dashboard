import { z } from "zod";

import { bucketName } from "@/features/cloudtrail/schemas/cloudtrail-schemas";

import { MANAGED_RULES, ruleOf } from "../lib/rules";

const ruleName = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(128, "At most 128 characters")
  .regex(/^[A-Za-z0-9_.-]+$/, "Letters, numbers, periods, underscores and dashes");

const roleArn = z
  .string()
  .trim()
  .regex(/^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/, "Pick a role");

const resourceType = z
  .string()
  .trim()
  .regex(/^AWS::[A-Za-z0-9]*::[A-Za-z0-9]+$/, "A resource type such as AWS::S3::Bucket");

export const ruleQuerySchema = z.object({ name: ruleName });

export const resourcesQuerySchema = z.object({ type: z.union([z.literal(""), resourceType]).default("") });

export const resourceQuerySchema = z.object({ type: resourceType, id: z.string().trim().min(1, "A resource ID").max(1024) });

export const setupSchema = z.object({
  roleArn,
  bucket: bucketName,
  prefix: z
    .string()
    .trim()
    .max(200, "At most 200 characters")
    .regex(/^[A-Za-z0-9!_.*'()/-]*$/, "Letters, numbers and ! _ . * ' ( ) / -")
    .refine((v) => !v.startsWith("/") && !v.endsWith("/"), "No slash at the start or end")
    .default(""),
  /** Start recording once it's set up. */
  start: z.boolean().default(true),
});

const RULE_IDS = MANAGED_RULES.map((r) => r.id) as [string, ...string[]];

export const ruleSchema = z
  .object({
    name: ruleName,
    identifier: z.enum(RULE_IDS, "Pick a managed rule"),
    params: z.record(z.string(), z.string().trim().max(256, "At most 256 characters")).default({}),
    /** Only rules with scope choices take this; empty for the rule's own types. */
    types: z.array(resourceType).max(10).default([]),
  })
  .superRefine((v, ctx) => {
    const rule = ruleOf(v.identifier);
    if (!rule) return;
    for (const p of rule.params) if (p.required && !v.params[p.key]) ctx.addIssue({ code: "custom", path: ["params", p.key], message: `Enter the ${p.label.toLowerCase()}` });
    for (const key of Object.keys(v.params)) if (!rule.params.some((p) => p.key === key)) ctx.addIssue({ code: "custom", path: ["params", key], message: `${rule.id} takes no ${key}` });
    const allowed = rule.scopeChoices ?? rule.types;
    for (const t of v.types) if (!allowed.includes(t)) ctx.addIssue({ code: "custom", path: ["types"], message: `${rule.id} can't check ${t}` });
  });

export const evaluateSchema = z.object({ names: z.array(ruleName).min(1, "Pick a rule").max(25, "At most 25 rules") });

export type TSetupBody = z.infer<typeof setupSchema>;
export type TRuleBody = z.infer<typeof ruleSchema>;
export type TEvaluateBody = z.infer<typeof evaluateSchema>;
