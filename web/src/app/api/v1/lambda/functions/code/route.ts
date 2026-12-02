import { functionQuerySchema } from "@/features/lambda/schemas/lambda-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { updateCode } from "@/server/lambda/deploy";

/** `multipart/form-data`: `file`, or `s3Bucket` and `s3Key`. */
export const PUT = route(async (request) => {
  const { name } = functionQuerySchema.parse(queryOf(request));
  return Response.json(await updateCode(name, request));
});
