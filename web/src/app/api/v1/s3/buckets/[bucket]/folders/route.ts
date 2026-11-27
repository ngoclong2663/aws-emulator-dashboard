import { createFolderBodySchema } from "@/features/s3/schemas/s3-schemas";
import { readJson, route } from "@/server/http/handler";
import { createFolder } from "@/server/s3/objects";

import { bucketParamSchema } from "@/server/s3/params";

export const POST = route<{ bucket: string }>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  const { key } = createFolderBodySchema.parse(await readJson(request));
  await createFolder(bucket, key);
  return Response.json({ key }, { status: 201 });
});
