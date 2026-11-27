import { route } from "@/server/http/handler";
import { deleteBucket } from "@/server/s3/buckets";

import { bucketParamSchema } from "@/server/s3/params";

export const DELETE = route<{ bucket: string }>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const force = new URL(request.url).searchParams.get("force") === "true";
  await deleteBucket(bucket, force);
  return new Response(null, { status: 204 });
});
