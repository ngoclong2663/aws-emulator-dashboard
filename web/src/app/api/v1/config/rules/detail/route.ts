import { ruleQuerySchema } from "@/features/config/schemas/config-schemas";
import { getRule } from "@/server/config/rules";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getRule(ruleQuerySchema.parse(queryOf(request)).name)));
