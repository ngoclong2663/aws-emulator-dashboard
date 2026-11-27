import { route } from "@/server/http/handler";
import { getObjectStream } from "@/server/s3/objects";

import { bucketParamSchema, keyFromQuery } from "@/server/s3/params";

/** Streams the object. `?inline=1` displays it (image previews); otherwise it downloads. */
export const GET = route<{ bucket: string }>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const key = keyFromQuery(request);
  const inline = new URL(request.url).searchParams.get("inline") === "1";
  return getObjectStream(bucket, key, inline);
});
