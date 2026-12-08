import { scheduledQuerySchema, scheduledSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { deleteScheduled, putScheduled } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putScheduled(scheduledSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = scheduledQuerySchema.parse(queryOf(request));
  await deleteScheduled(q.group, q.name);
  return new Response(null, { status: 204 });
});
