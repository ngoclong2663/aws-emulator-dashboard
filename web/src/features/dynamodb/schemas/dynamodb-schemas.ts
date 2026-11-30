import { z } from "zod";

export const tableNameSchema = z
  .string()
  .trim()
  .min(3, "Use 3 to 255 characters")
  .max(255, "Use 3 to 255 characters")
  .regex(/^[a-zA-Z0-9_.-]+$/, "Use letters, digits, underscores, hyphens and dots only");

const attributeNameSchema = z.string().trim().min(1, "Enter an attribute name").max(255, "At most 255 characters");
const keyTypeSchema = z.enum(["S", "N", "B"]);

export const createTableSchema = z
  .object({
    name: tableNameSchema,
    partitionKey: z.object({ name: attributeNameSchema, type: keyTypeSchema }),
    sortKey: z.object({ name: z.string().trim().max(255), type: keyTypeSchema }),
  })
  .refine((v) => v.sortKey.name === "" || v.sortKey.name !== v.partitionKey.name, {
    message: "The sort key must differ from the partition key",
    path: ["sortKey", "name"],
  });
export type TCreateTableValues = z.infer<typeof createTableSchema>;

/** Body of POST /dynamodb/tables, after the form drops an empty sort key. */
export const createTableBodySchema = z.object({
  name: tableNameSchema,
  partitionKey: z.object({ name: attributeNameSchema, type: keyTypeSchema }),
  sortKey: z.object({ name: attributeNameSchema, type: keyTypeSchema }).nullable().default(null),
});
export type TCreateTableBody = z.infer<typeof createTableBodySchema>;

/** A DynamoDB JSON value. Checked loosely here; the emulator does the full validation. */
const attributeValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.object({ S: z.string() }).strict(),
    z.object({ N: z.string() }).strict(),
    z.object({ B: z.string() }).strict(),
    z.object({ BOOL: z.boolean() }).strict(),
    z.object({ NULL: z.literal(true) }).strict(),
    z.object({ SS: z.array(z.string()).min(1) }).strict(),
    z.object({ NS: z.array(z.string()).min(1) }).strict(),
    z.object({ BS: z.array(z.string()).min(1) }).strict(),
    z.object({ L: z.array(attributeValueSchema) }).strict(),
    z.object({ M: z.record(z.string(), attributeValueSchema) }).strict(),
  ]),
);
export const itemSchema = z.record(z.string().min(1), attributeValueSchema);

const startKeySchema = itemSchema.nullable().optional();
const limitSchema = z.number().int().min(1).max(1000).default(50);

export const scanBodySchema = z.object({
  indexName: z.string().min(1).max(255).optional(),
  limit: limitSchema,
  startKey: startKeySchema,
});

export const queryBodySchema = z.object({
  indexName: z.string().min(1).max(255).optional(),
  partitionValue: z.string().min(1, "Enter a partition key value"),
  sort: z
    .object({
      operator: z.enum(["=", "<", "<=", ">", ">=", "begins_with", "between"]),
      value: z.string().min(1, "Enter a sort key value"),
      value2: z.string().optional(),
    })
    .refine((s) => s.operator !== "between" || (s.value2 ?? "").length > 0, { message: "Enter both values for between", path: ["value2"] })
    .optional(),
  descending: z.boolean().default(false),
  limit: limitSchema,
  startKey: startKeySchema,
});

export const putItemBodySchema = z.object({ item: itemSchema });
export const deleteItemsBodySchema = z.object({ keys: z.array(itemSchema).min(1).max(1000) });

export const indexNameSchema = z
  .string()
  .trim()
  .min(3, "Use 3 to 255 characters")
  .max(255, "Use 3 to 255 characters")
  .regex(/^[a-zA-Z0-9_.-]+$/, "Use letters, digits, underscores, hyphens and dots only");
export const createIndexSchema = z
  .object({
    name: indexNameSchema,
    partitionKey: z.object({ name: attributeNameSchema, type: keyTypeSchema }),
    sortKey: z.object({ name: attributeNameSchema, type: keyTypeSchema }).nullable().default(null),
    projection: z.enum(["ALL", "KEYS_ONLY"]).default("ALL"),
  })
  .refine((v) => v.sortKey?.name !== v.partitionKey.name, { message: "The sort key must differ from the partition key", path: ["sortKey"] });
export type TCreateIndexBody = z.output<typeof createIndexSchema>;
export const indexQuerySchema = z.object({ name: z.string({ error: "name is required" }).min(1, "name is required").max(255) });

export const ttlSchema = z.object({ enabled: z.boolean(), attribute: attributeNameSchema });
export type TTtlBody = z.output<typeof ttlSchema>;
/** Null turns the stream off. */
export const streamSchema = z.object({ viewType: z.enum(["KEYS_ONLY", "NEW_IMAGE", "OLD_IMAGE", "NEW_AND_OLD_IMAGES"]).nullable() });
export const protectionSchema = z.object({ enabled: z.boolean() });
export const statementSchema = z.object({
  statement: z.string().trim().min(1, "Enter a statement").max(8192, "At most 8,192 characters"),
  limit: limitSchema,
  nextToken: z.string().min(1).nullable().default(null),
});
export type TStatementBody = z.input<typeof statementSchema>;
