import { z } from "zod";

const iamName = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `Enter a ${label}`)
    .max(max, `At most ${max} characters`)
    .regex(/^[\w+=,.@-]+$/, "Use letters, digits and + = , . @ _ - only");

export const userNameSchema = iamName("user name", 64);
export const roleNameSchema = iamName("role name", 64);
export const policyNameSchema = iamName("policy name", 128);

/** A JSON policy document with at least one statement. The emulator does the full validation. */
export const policyDocumentSchema = z
  .string()
  .trim()
  .min(1, "Enter a policy document")
  .superRefine((text, ctx) => {
    try {
      const doc = JSON.parse(text) as { Statement?: unknown };
      if (!doc || typeof doc !== "object" || !doc.Statement) ctx.addIssue({ code: "custom", message: "A policy needs a Statement" });
    } catch (err) {
      ctx.addIssue({ code: "custom", message: `Invalid JSON: ${(err as Error).message}` });
    }
  });

export const pathSchema = z
  .string()
  .trim()
  .regex(/^(\/|\/[\x21-\x7E]*\/)$/, "A path starts and ends with /, for example /dev/")
  .default("/");

export const createUserSchema = z.object({ name: userNameSchema, path: pathSchema });
export type TCreateUserValues = z.input<typeof createUserSchema>;

export const createRoleSchema = z.object({
  name: roleNameSchema,
  description: z.string().trim().max(1000).default(""),
  trustPolicy: policyDocumentSchema,
});
export type TCreateRoleValues = z.input<typeof createRoleSchema>;

export const createPolicySchema = z.object({
  name: policyNameSchema,
  description: z.string().trim().max(1000).default(""),
  document: policyDocumentSchema,
});
export type TCreatePolicyValues = z.input<typeof createPolicySchema>;

export const policyArnSchema = z.string().regex(/^arn:aws:iam::(aws|\d{12}):policy\/.+/, "Not a policy ARN");
export const attachPolicyBodySchema = z.object({ policyArns: z.array(policyArnSchema).min(1).max(20) });
export const detachPolicyBodySchema = z.object({ policyArn: policyArnSchema });
export const accessKeyStatusSchema = z.object({ status: z.enum(["Active", "Inactive"]) });

export const createGroupSchema = z.object({ name: iamName("group name", 128), path: pathSchema });
export type TCreateGroupValues = z.input<typeof createGroupSchema>;
export const memberBodySchema = z.object({ userName: userNameSchema });
export const inlinePolicySchema = z.object({ name: policyNameSchema, document: policyDocumentSchema });
export type TInlinePolicyBody = z.output<typeof inlinePolicySchema>;
export const policyVersionSchema = z.object({ document: policyDocumentSchema });
const versionIdSchema = z.string({ error: "versionId is required" }).regex(/^v\d+$/, "Not a policy version");
export const defaultVersionSchema = z.object({ versionId: versionIdSchema });

export const simulateSchema = z.object({
  principalArn: z.string().regex(/^arn:aws:iam::\d{12}:(user|role|group)\/.+/, "Not a user, role or group ARN"),
  actions: z
    .array(z.string().trim().regex(/^[a-z0-9-]+:[A-Za-z0-9*]+$/, "An action looks like s3:GetObject"))
    .min(1, "Enter at least one action")
    .max(50, "At most 50 actions"),
  /** Empty: every resource. */
  resources: z.array(z.string().trim().regex(/^(\*|arn:.+)$/, "A resource is an ARN or *")).max(20, "At most 20 resources").default([]),
});
export type TSimulateBody = z.output<typeof simulateSchema>;

export const policyQuerySchema = z.object({ policy: z.string({ error: "policy is required" }).min(1, "policy is required").max(128) });
export const versionQuerySchema = defaultVersionSchema;
