import { z } from "zod";

/** S3 general-purpose bucket naming rules. Shared by the server and the forms. */
export const bucketNameSchema = z
  .string()
  .trim()
  .min(3, "Use 3 to 63 characters")
  .max(63, "Use 3 to 63 characters")
  .regex(/^[a-z0-9.-]+$/, "Use lowercase letters, digits, dots and hyphens only")
  .regex(/^[a-z0-9].*[a-z0-9]$/, "Start and end with a letter or digit")
  .refine((name) => !/\.\./.test(name), "No two dots in a row")
  .refine((name) => !/^\d{1,3}(\.\d{1,3}){3}$/.test(name), "Must not look like an IP address")
  .refine(
    (name) => !/^(xn--|sthree-|amzn-s3-demo-)/.test(name) && !/(-s3alias|--ol-s3|\.mrap|--x-s3|--table-s3)$/.test(name),
    "This prefix or suffix is reserved by S3",
  );

export const createBucketSchema = z.object({ name: bucketNameSchema });
export type TCreateBucketValues = z.infer<typeof createBucketSchema>;

/** A folder name typed by the user, inside the current prefix. */
export const folderNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a folder name")
  .max(200, "Keep it under 200 characters")
  .refine((name) => !name.includes("/"), "Use a name without slashes");

export const createFolderSchema = z.object({ name: folderNameSchema });
export type TCreateFolderValues = z.infer<typeof createFolderSchema>;

export const objectKeySchema = z.string().min(1, "key is required").max(1024, "keys are at most 1,024 bytes");
export const prefixSchema = z.string().max(1024).default("");

export const listObjectsQuerySchema = z.object({
  prefix: prefixSchema,
  search: z.string().max(1024).default(""),
  token: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

export const deleteObjectsSchema = z
  .object({
    keys: z.array(objectKeySchema).max(1000).default([]),
    prefixes: z.array(z.string().min(1).max(1024)).max(100).default([]),
  })
  .refine((v) => v.keys.length + v.prefixes.length > 0, "Select at least one object or folder");

export const createFolderBodySchema = z.object({
  key: objectKeySchema.refine((k) => k.endsWith("/"), "A folder key ends with /"),
});
