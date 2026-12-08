import { resourceServerDeleteSchema, resourceServerSchema } from "@/features/cognito/schemas/cognito-schemas";
import { deleteResourceServer, putResourceServer } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putResourceServer(resourceServerSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = resourceServerDeleteSchema.parse(queryOf(request));
  await deleteResourceServer(q.poolId, q.identifier);
  return new Response(null, { status: 204 });
});
