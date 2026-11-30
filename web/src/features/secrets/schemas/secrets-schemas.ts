import { z } from "zod";

/** 65,536: AWS's limit, measured on 1.0.635. */
export const MAX_SECRET_CHARS = 65536;

export const secretNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a secret name")
  .max(512, "At most 512 characters")
  .regex(/^[A-Za-z0-9/_+=.@!-]+$/, "Use letters, digits and / _ + = . @ ! -");

const tagSchema = z.object({ key: z.string().trim().min(1, "Enter a key").max(128), value: z.string().max(256) });
const tagsSchema = z.array(tagSchema).max(50, "At most 50 tags");
const valueSchema = z.string().min(1, "Enter a value").max(MAX_SECRET_CHARS, "A secret can be at most 65,536 characters");
const descriptionSchema = z.string().max(2048, "At most 2,048 characters");

export const createSecretSchema = z.object({
  name: secretNameSchema,
  description: descriptionSchema.default(""),
  value: valueSchema,
  tags: tagsSchema.default([]),
});
export type TCreateSecretValues = z.input<typeof createSecretSchema>;
export type TCreateSecretBody = z.output<typeof createSecretSchema>;

/** Fields left out keep their value; `tags` replaces the whole set. */
export const updateSecretSchema = z.object({ description: descriptionSchema.optional(), tags: tagsSchema.optional() });
export type TUpdateSecretBody = z.output<typeof updateSecretSchema>;

export const putValueSchema = z.object({ value: valueSchema });
export type TPutValueBody = z.output<typeof putValueSchema>;

export const deleteSecretSchema = z.object({
  recoveryWindowDays: z.number().int().min(7, "Recovery window: 7–30 days").max(30, "Recovery window: 7–30 days").default(30),
  /** Deletes at once, with no recovery. */
  force: z.boolean().default(false),
});
export type TDeleteSecretBody = z.output<typeof deleteSecretSchema>;

// --- Query strings

export const listSecretsQuerySchema = z.object({ includeDeleted: z.enum(["true", "false"]).default("false") });
export const secretQuerySchema = z.object({ id: z.string({ error: "id is required" }).min(1, "id is required").max(2048) });
export const secretValueQuerySchema = secretQuerySchema.extend({ stage: z.string().min(1).max(256).default("AWSCURRENT") });
export const randomPasswordQuerySchema = z.object({
  length: z.coerce.number().int().min(4, "Length: 4–4096").max(4096, "Length: 4–4096").default(32),
  excludePunctuation: z.enum(["true", "false"]).default("false"),
});
