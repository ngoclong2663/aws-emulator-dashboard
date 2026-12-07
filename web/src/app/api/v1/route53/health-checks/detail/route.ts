import { healthCheckQuerySchema } from "@/features/route53/schemas/route53-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getHealthCheck } from "@/server/route53/health-checks";

export const GET = route(async (request) => Response.json(await getHealthCheck(healthCheckQuerySchema.parse(queryOf(request)).id)));
