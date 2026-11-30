import "server-only";

import { z } from "zod";

import { queryOf } from "@/server/http/query";

export const nameParamSchema = z.object({ name: z.string().min(1).max(128) });
export const keyParamSchema = z.object({ name: z.string().min(1).max(128), keyId: z.string().min(16).max(128) });

export function arnFromQuery(request: Request): string {
  return z
    .object({ arn: z.string({ error: "arn is required" }).regex(/^arn:aws:iam::(aws|\d{12}):policy\/.+/, "Not a policy ARN") })
    .parse(queryOf(request)).arn;
}
