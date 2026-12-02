import { functionQuerySchema } from "@/features/lambda/schemas/lambda-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { createFunction, deleteFunction } from "@/server/lambda/deploy";
import { listFunctions } from "@/server/lambda/functions";

export const GET = route(async () => Response.json({ functions: await listFunctions() }));

/** `multipart/form-data`: the settings, then `file`, or `s3Bucket` and `s3Key`. */
export const POST = route(async (request) => Response.json(await createFunction(request), { status: 201 }));

export const DELETE = route(async (request) => {
  const { name } = functionQuerySchema.parse(queryOf(request));
  await deleteFunction(name);
  return new Response(null, { status: 204 });
});
