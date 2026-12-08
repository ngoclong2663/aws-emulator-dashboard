import { childQuerySchema, integrationSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteIntegration, putIntegration } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

const query = childQuerySchema("an integration");

export const PUT = route(async (request) => Response.json(await putIntegration(integrationSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = query.parse(queryOf(request));
  await deleteIntegration(q.apiId, q.id);
  return new Response(null, { status: 204 });
});
