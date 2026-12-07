import { putMetricSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { putMetric } from "@/server/cloudwatch/metrics";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await putMetric(putMetricSchema.parse(await readJson(request)))));
