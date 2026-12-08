import { groupDeleteSchema, groupSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { listGroups } from "@/server/autoscaling/groups";
import { deleteGroup, putGroup } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listGroups()));

export const PUT = route(async (request) => Response.json(await putGroup(groupSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = groupDeleteSchema.parse(queryOf(request));
  await deleteGroup(q.name, q.force);
  return new Response(null, { status: 204 });
});
