import { route } from "@/server/http/handler";
import { getObjectDetails } from "@/server/s3/objects";

import { bucketParamSchema, keyFromQuery } from "@/server/s3/params";

export const GET = route<{ bucket: string }>(async (request, params) => {
  const { bucket } = bucketParamSchema.parse(params);
  return Response.json(await getObjectDetails(bucket, keyFromQuery(request)));
});
