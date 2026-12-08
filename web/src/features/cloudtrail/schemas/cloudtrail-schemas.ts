import { z } from "zod";

export const READ_WRITE = ["All", "ReadOnly", "WriteOnly"] as const;
export const READ_ONLY_FILTERS = ["all", "true", "false"] as const;
export const POLICY_SERVICES = ["cloudtrail", "config"] as const;

const trailName = z
  .string()
  .trim()
  .min(3, "At least 3 characters")
  .max(128, "At most 128 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Letters, numbers, periods, underscores and dashes, starting with a letter or number")
  .refine((v) => !/[._-]{2}/.test(v) && !/[._-]$/.test(v), "No two symbols in a row, and no symbol at the end");

export const bucketName = z
  .string()
  .trim()
  .min(3, "Pick a bucket")
  .max(63, "At most 63 characters")
  .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, "A bucket name: lowercase letters, numbers, periods and dashes");

const keyPrefix = z
  .string()
  .trim()
  .max(200, "At most 200 characters")
  .regex(/^[A-Za-z0-9!_.*'()/-]*$/, "Letters, numbers and ! _ . * ' ( ) / -")
  .refine((v) => !v.startsWith("/") && !v.endsWith("/"), "No slash at the start or end")
  .default("");

const stamp = z
  .string()
  .trim()
  .refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "A date and time")
  .default("");

export const eventsQuerySchema = z.object({
  name: z.string().trim().max(128).default(""),
  user: z.string().trim().max(128).default(""),
  /** A service's short name ("sqs") or its event source ("sqs.amazonaws.com"). */
  source: z.string().trim().max(128).default(""),
  readOnly: z.enum(READ_ONLY_FILTERS).default("false"),
  errors: z.enum(["true", "false"]).default("false"),
  start: stamp,
  end: stamp,
  next: z.string().max(4096).default(""),
});

export const eventQuerySchema = z.object({ id: z.string().trim().min(1, "An event ID").max(128) });

export const trailQuerySchema = z.object({ name: trailName });

export const trailSchema = z.object({
  name: trailName,
  bucket: bucketName,
  prefix: keyPrefix,
  multiRegion: z.boolean().default(true),
  validation: z.boolean().default(false),
  /** Start logging once it's created. */
  logging: z.boolean().default(true),
  /** Update the trail of this name instead of creating one. */
  update: z.boolean().default(false),
});

export const loggingSchema = z.object({ name: trailName, on: z.boolean() });

export const selectorsSchema = z.object({
  name: trailName,
  readWrite: z.enum(READ_WRITE).default("All"),
  management: z.boolean().default(true),
  dataBuckets: z.array(bucketName).max(20, "At most 20 buckets").default([]),
});

export const bucketPolicySchema = z.object({
  bucket: bucketName,
  service: z.enum(POLICY_SERVICES),
  prefix: keyPrefix,
});

export type TEventsQuery = z.infer<typeof eventsQuerySchema>;
export type TTrailBody = z.infer<typeof trailSchema>;
export type TLoggingBody = z.infer<typeof loggingSchema>;
export type TSelectorsBody = z.infer<typeof selectorsSchema>;
export type TBucketPolicyBody = z.infer<typeof bucketPolicySchema>;
