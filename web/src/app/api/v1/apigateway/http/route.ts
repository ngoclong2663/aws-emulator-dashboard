import { apiQuerySchema, httpApiSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteHttpApi, putHttpApi } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putHttpApi(httpApiSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteHttpApi(apiQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
