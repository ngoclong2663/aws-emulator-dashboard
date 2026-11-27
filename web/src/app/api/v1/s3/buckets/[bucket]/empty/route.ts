import { route } from "@/server/http/handler";
import { emptyBucket } from "@/server/s3/buckets";
import { bucketParamSchema } from "@/server/s3/params";

/** Deletes every object, version and delete marker, and keeps the bucket. */
export const POST = route<{ bucket: string }>(async (_request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  return Response.json({ deleted: await emptyBucket(bucket) });
});
