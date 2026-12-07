import { logGroupQuerySchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getGroup } from "@/server/logs/groups";

export const GET = route(async (request) => Response.json(await getGroup(logGroupQuerySchema.parse(queryOf(request)).name)));
