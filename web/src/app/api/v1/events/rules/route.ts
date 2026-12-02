import { rulesQuerySchema } from "@/features/events/schemas/events-schemas";
import { listRules } from "@/server/events/rules";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json({ rules: await listRules(rulesQuerySchema.parse(queryOf(request)).bus) }));
