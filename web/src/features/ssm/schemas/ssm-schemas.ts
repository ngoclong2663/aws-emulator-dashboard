import { z } from "zod";

/** Measured on 1.0.635: the limits count UTF-8 bytes, not characters. */
export const TIER_MAX_BYTES = { Standard: 4096, Advanced: 8192 } as const;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

export const parameterNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a parameter name")
  .max(1011, "At most 1,011 characters")
  .regex(/^[A-Za-z0-9_.\-/]+$/, "Use letters, digits and . - _ /")
  .refine((n) => !n.includes("/") || n.startsWith("/"), "A name with a path starts with /")
  .refine((n) => !n.endsWith("/") && !n.includes("//"), "A name can't end with / or contain //")
  .refine((n) => !/^\/?(aws|ssm)/i.test(n), "Names can't start with aws or ssm");

const tagSchema = z.object({ key: z.string().trim().min(1, "Enter a key").max(128), value: z.string().max(256) });
const valueSchema = z.string().min(1, "Enter a value");
const descriptionSchema = z.string().max(1024, "At most 1,024 characters").default("");

/** Size is left to AWS Emulator, which answers PARAMETER_TOO_LARGE. */
export const createParameterSchema = z.object({
  name: parameterNameSchema,
  type: z.enum(["String", "StringList", "SecureString"]).default("String"),
  tier: z.enum(["Standard", "Advanced"]).default("Standard"),
  value: valueSchema,
  description: descriptionSchema,
  tags: z.array(tagSchema).max(50, "At most 50 tags").default([]),
});
export type TCreateParameterBody = z.output<typeof createParameterSchema>;

type TSized = { value: string; tier: "Standard" | "Advanced" };
const fitsTier = (v: TSized) => byteLength(v.value) <= TIER_MAX_BYTES[v.tier];
const tooLarge = { message: "The value is too large for this tier", path: ["value"] };

export const createParameterFormSchema = createParameterSchema.refine(fitsTier, tooLarge);
export type TCreateParameterValues = z.input<typeof createParameterFormSchema>;

export const updateParameterSchema = z.object({
  value: valueSchema,
  description: z.string().max(1024, "At most 1,024 characters").optional(),
  /** Standard can become Advanced, never the reverse (an AWS rule). Omit to keep the tier. */
  tier: z.enum(["Standard", "Advanced"]).optional(),
});
export type TUpdateParameterBody = z.output<typeof updateParameterSchema>;

export const updateParameterFormSchema = updateParameterSchema
  .extend({ tier: z.enum(["Standard", "Advanced"]) })
  .refine(fitsTier, tooLarge);
export type TUpdateParameterValues = z.input<typeof updateParameterFormSchema>;

export const deleteParametersSchema = z.object({
  names: z.array(z.string().min(1)).min(1, "Select at least one parameter").max(1000, "At most 1,000 parameters at once"),
});

export const labelSchema = z
  .string()
  .trim()
  .min(1, "Enter a label")
  .max(100, "At most 100 characters")
  .regex(/^[A-Za-z0-9_.-]+$/, "Use letters, digits and . - _")
  .refine((l) => !/^(\d|aws|ssm)/i.test(l), "A label can't start with a digit, aws or ssm");

export const labelVersionSchema = z.object({
  version: z.number().int().min(1),
  labels: z.array(labelSchema).min(1, "Enter a label").max(10, "At most 10 labels"),
});
export type TLabelVersionBody = z.output<typeof labelVersionSchema>;

// --- Query strings

const pathSchema = z.string().max(1011).regex(/^\//, "A path starts with /");
export const listParametersQuerySchema = z.object({
  path: pathSchema.default("/"),
  recursive: z.enum(["true", "false"]).default("true"),
});
export const parameterQuerySchema = z.object({ name: z.string({ error: "name is required" }).min(1, "name is required").max(2048) });
export const valueQuerySchema = parameterQuerySchema.extend({
  decrypt: z.enum(["true", "false"]).default("false"),
  /** A version number or a label. */
  selector: z.string().max(100).default(""),
});
export const exportQuerySchema = z.object({ path: pathSchema.default("/"), format: z.enum(["env", "json"]).default("env") });
