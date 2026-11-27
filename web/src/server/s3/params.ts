import "server-only";

import { z } from "zod";

/** Existing bucket names (may predate today's naming rules), as received in the path. */
export const bucketParamSchema = z.object({ bucket: z.string().min(1).max(255) });

export function keyFromQuery(request: Request): string {
  return z
    .string({ error: "key is required" })
    .min(1, "key is required")
    .max(1024)
    .parse(new URL(request.url).searchParams.get("key") ?? undefined);
}
