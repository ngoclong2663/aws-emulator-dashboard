import { clientDeleteSchema, clientSchema } from "@/features/cognito/schemas/cognito-schemas";
import { deleteClient, putClient } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putClient(clientSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = clientDeleteSchema.parse(queryOf(request));
  await deleteClient(q.poolId, q.id);
  return new Response(null, { status: 204 });
});
