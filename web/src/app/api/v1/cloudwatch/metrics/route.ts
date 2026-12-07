import { metricsQuerySchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listMetrics } from "@/server/cloudwatch/metrics";

export const GET = route(async (request) => Response.json(await listMetrics(metricsQuerySchema.parse(queryOf(request)).namespace)));
