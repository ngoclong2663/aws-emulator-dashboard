import { childQuerySchema, authorizerSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteAuthorizer, putAuthorizer } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

const query = childQuerySchema("an authorizer");

export const PUT = route(async (request) => Response.json(await putAuthorizer(authorizerSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = query.parse(queryOf(request));
  await deleteAuthorizer(q.apiId, q.id);
  return new Response(null, { status: 204 });
});
