import { policyQuerySchema, policySchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { deletePolicy, putPolicy } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putPolicy(policySchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = policyQuerySchema.parse(queryOf(request));
  await deletePolicy(q.group, q.name);
  return new Response(null, { status: 204 });
});
