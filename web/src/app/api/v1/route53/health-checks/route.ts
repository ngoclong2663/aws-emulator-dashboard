import { healthCheckCreateSchema, healthCheckQuerySchema } from "@/features/route53/schemas/route53-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { createHealthCheck, deleteHealthCheck, listHealthChecks } from "@/server/route53/health-checks";

export const GET = route(async () => Response.json(await listHealthChecks()));

export const POST = route(async (request) => Response.json(await createHealthCheck(healthCheckCreateSchema.parse(await readJson(request))), { status: 201 }));

export const DELETE = route(async (request) => {
  await deleteHealthCheck(healthCheckQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
