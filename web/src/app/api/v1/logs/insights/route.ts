import { insightsSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { readJson, route } from "@/server/http/handler";
import { insights } from "@/server/logs/groups";

export const POST = route(async (request) => Response.json(await insights(insightsSchema.parse(await readJson(request)))));
