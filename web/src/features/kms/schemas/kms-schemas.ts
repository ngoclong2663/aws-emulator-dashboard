import { z } from "zod";

/** A key ID, a key ARN, an alias name or an alias ARN. */
const keyRef = z.string().regex(/^[\w/:.-]{1,2048}$/, "Not a key ID, key ARN or alias");
const bytes = (s: string) => new TextEncoder().encode(s).length;

export const keyQuerySchema = z.object({ id: keyRef });

/** Pairs of text that must be given again, exactly, to decrypt. */
const context = z
  .record(z.string().min(1, "A context key can't be empty").max(2048), z.string().max(2048))
  .refine((c) => Object.keys(c).length <= 64, "At most 64 pairs")
  .default({});

export const encryptSchema = z.object({
  keyId: keyRef,
  plaintext: z
    .string()
    .min(1, "Enter some text")
    .refine((t) => bytes(t) <= 4096, "At most 4,096 bytes: use a data key for more"),
  context,
});
export type TEncryptBody = z.output<typeof encryptSchema>;

export const decryptSchema = z.object({
  ciphertext: z
    .string()
    .trim()
    .min(1, "Paste a ciphertext")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "A ciphertext is base64")
    .max(8192, "Too long for a KMS ciphertext"),
  context,
});
export type TDecryptBody = z.output<typeof decryptSchema>;

export const dataKeySchema = z.object({ keyId: keyRef, spec: z.enum(["AES_256", "AES_128"]).default("AES_256"), context });
export type TDataKeyBody = z.output<typeof dataKeySchema>;

export const keyStateSchema = z.object({ id: keyRef, enabled: z.boolean() });
export const rotationSchema = z.object({ id: keyRef, enabled: z.boolean(), periodDays: z.number().int().min(90, "At least 90 days").max(2560, "At most 2,560 days").optional() });
export const rotateSchema = z.object({ id: keyRef });
export const deletionSchema = z.object({ id: keyRef, days: z.number().int().min(7, "At least 7 days").max(30, "At most 30 days") });
export type TKeyState = z.output<typeof keyStateSchema>;
export type TRotationBody = z.output<typeof rotationSchema>;
export type TDeletionBody = z.output<typeof deletionSchema>;
