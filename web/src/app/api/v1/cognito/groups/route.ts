import { groupDeleteSchema, groupSchema } from "@/features/cognito/schemas/cognito-schemas";
import { deleteGroup, putGroup } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putGroup(groupSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = groupDeleteSchema.parse(queryOf(request));
  await deleteGroup(q.poolId, q.name);
  return new Response(null, { status: 204 });
});
