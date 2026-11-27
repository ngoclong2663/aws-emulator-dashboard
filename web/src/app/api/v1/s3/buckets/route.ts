import { createBucketSchema } from "@/features/s3/schemas/s3-schemas";
import { readJson, route } from "@/server/http/handler";
import { createBucket, listBuckets } from "@/server/s3/buckets";

export const GET = route(async () => Response.json(await listBuckets()));

export const POST = route(async (request) => {
  const { name } = createBucketSchema.parse(await readJson(request));
  await createBucket(name);
  return Response.json({ name }, { status: 201 });
});
