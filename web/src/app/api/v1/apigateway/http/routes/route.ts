import { childQuerySchema, routeSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteRoute, putRoute } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

const query = childQuerySchema("a route");

export const PUT = route(async (request) => Response.json(await putRoute(routeSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = query.parse(queryOf(request));
  await deleteRoute(q.apiId, q.id);
  return new Response(null, { status: 204 });
});
