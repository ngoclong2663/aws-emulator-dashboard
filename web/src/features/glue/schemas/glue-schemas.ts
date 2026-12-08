import { z } from "zod";

/** Glue and Athena names: lowercase letters, numbers and underscores (Athena lowercases them anyway). */
export const catalogName = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(255, "At most 255 characters")
  .regex(/^[A-Za-z0-9_]+$/, "Letters, numbers and underscores");

export const databaseQuerySchema = z.object({ name: catalogName });
export const tableQuerySchema = z.object({ database: catalogName, name: catalogName });

export const databaseSchema = z.object({
  name: catalogName,
  description: z.string().trim().max(2048, "At most 2,048 characters").default(""),
});

export type TDatabaseBody = z.infer<typeof databaseSchema>;
