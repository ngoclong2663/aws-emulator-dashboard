import { ruleInputQuerySchema } from "@/features/events/schemas/events-schemas";
import { getRuleInput } from "@/server/events/rules";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const { bus, name, target } = ruleInputQuerySchema.parse(queryOf(request));
  return Response.json(await getRuleInput(bus, name, target), NO_STORE);
});
