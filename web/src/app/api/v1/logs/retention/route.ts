import { retentionSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { readJson, route } from "@/server/http/handler";
import { setRetention } from "@/server/logs/groups";

export const PUT = route(async (request) => Response.json(await setRetention(retentionSchema.parse(await readJson(request)))));
