import { z } from "zod";

export const cacheParamSchema = z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,49}$/, "Not a cache identifier") });
/** Parameter groups also have dots ("default.valkey8.cluster.on"). */
export const cacheParameterGroupParamSchema = z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9.-]{0,254}$/, "Not a parameter group name") });
export const cachesQuerySchema = z.object({ vpc: z.string().regex(/^vpc-[0-9a-f]{8,17}$/, "Not a VPC ID").optional() });
