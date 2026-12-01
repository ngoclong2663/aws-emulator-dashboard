import { z } from "zod";

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9-]{0,62}$/;

export const databaseParamSchema = z.object({ id: z.string().regex(IDENTIFIER, "Not a database identifier") });
/** Parameter groups also have dots ("default.postgres18"). */
export const parameterGroupParamSchema = z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9.-]{0,254}$/, "Not a parameter group name") });
export const databasesQuerySchema = z.object({ vpc: z.string().regex(/^vpc-[0-9a-f]{8,17}$/, "Not a VPC ID").optional() });
export const logQuerySchema = z.object({ file: z.string({ error: "file is required" }).min(1, "file is required").max(1024) });
