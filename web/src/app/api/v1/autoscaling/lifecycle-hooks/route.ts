import { hookQuerySchema, hookSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { deleteHook, putHook } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putHook(hookSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = hookQuerySchema.parse(queryOf(request));
  await deleteHook(q.group, q.name);
  return new Response(null, { status: 204 });
});
