import { ruleQuerySchema } from "@/features/events/schemas/events-schemas";
import { getRule } from "@/server/events/rules";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const { bus, name } = ruleQuerySchema.parse(queryOf(request));
  return Response.json(await getRule(bus, name));
});
