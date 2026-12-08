import { z } from "zod";

import { catalogName } from "@/features/glue/schemas/glue-schemas";

export const workgroupName = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(128, "At most 128 characters")
  .regex(/^[A-Za-z0-9._-]+$/, "Letters, numbers, periods, underscores and dashes");

/** An S3 folder for query results: s3://bucket/ or s3://bucket/prefix/. */
export const outputLocation = z
  .string()
  .trim()
  .regex(/^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](\/[A-Za-z0-9!_.*'()/=-]*)?$/, "An S3 folder such as s3://my-bucket/results/");

const queryId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{1,128}$/, "A query execution ID");

export const querySchema = z.object({
  sql: z.string().trim().min(1, "Enter a query").max(262144, "At most 256 KB of SQL"),
  database: z.union([z.literal(""), catalogName]).default(""),
  workgroup: workgroupName.default("primary"),
  /** Only when the workgroup has none. */
  outputLocation: z.union([z.literal(""), outputLocation]).default(""),
});

export const queriesQuerySchema = z.object({ workgroup: z.union([z.literal(""), workgroupName]).default(""), next: z.string().max(2048).default("") });
export const queryQuerySchema = z.object({ id: queryId, next: z.string().max(2048).default("") });
export const stopSchema = z.object({ id: queryId });

export const workgroupSchema = z.object({
  name: workgroupName,
  description: z.string().trim().max(1024, "At most 1,024 characters").default(""),
  outputLocation: z.union([z.literal(""), outputLocation]).default(""),
  enforce: z.boolean().default(false),
  /** Megabytes a query may scan; 0 for no limit. Athena's minimum is 10 MB. */
  cutoffMb: z
    .number("Enter a number")
    .int("A whole number")
    .min(0, "0 or more")
    .max(1048576, "At most 1,048,576 MB")
    .refine((v) => v === 0 || v >= 10, "At least 10 MB, or 0 for no limit")
    .default(0),
  update: z.boolean().default(false),
});
export const workgroupQuerySchema = z.object({ name: workgroupName });

export const savedSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(128, "At most 128 characters"),
  description: z.string().trim().max(1024, "At most 1,024 characters").default(""),
  database: catalogName,
  sql: z.string().trim().min(1, "Enter a query").max(262144, "At most 256 KB of SQL"),
  workgroup: workgroupName.default("primary"),
});
export const savedQuerySchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,128}$/, "A saved query ID"),
});

export const partitionsSchema = z.object({ database: catalogName, table: catalogName, workgroup: workgroupName.default("primary") });
export const cleanupSchema = z.object({ workgroup: workgroupName });

export type TQueryBody = z.infer<typeof querySchema>;
export type TWorkgroupBody = z.infer<typeof workgroupSchema>;
export type TSavedBody = z.infer<typeof savedSchema>;
export type TPartitionsBody = z.infer<typeof partitionsSchema>;
