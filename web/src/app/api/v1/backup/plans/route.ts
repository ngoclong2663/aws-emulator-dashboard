import { planQuerySchema, planSchema } from "@/features/backup/schemas/backup-schemas";
import { deletePlan, listPlans, putPlan } from "@/server/backup/plans";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ plans: await listPlans() }));

export const PUT = route(async (request) => Response.json(await putPlan(planSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deletePlan(planQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
