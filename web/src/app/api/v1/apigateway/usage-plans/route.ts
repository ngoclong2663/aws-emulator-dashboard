import { planQuerySchema, usagePlanSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deletePlan, listPlans, putPlan } from "@/server/apigateway/keys";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listPlans()));

export const PUT = route(async (request) => Response.json(await putPlan(usagePlanSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deletePlan(planQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
