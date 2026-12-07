import { searchSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { readJson, route } from "@/server/http/handler";
import { search } from "@/server/logs/groups";

export const POST = route(async (request) => Response.json(await search(searchSchema.parse(await readJson(request)))));
