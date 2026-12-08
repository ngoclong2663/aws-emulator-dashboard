import { keyQuerySchema, keySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteKey, listKeys, putKey } from "@/server/apigateway/keys";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listKeys()));

export const PUT = route(async (request) => Response.json(await putKey(keySchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteKey(keyQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
