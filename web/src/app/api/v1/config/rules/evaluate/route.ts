import { evaluateSchema } from "@/features/config/schemas/config-schemas";
import { evaluateRules } from "@/server/config/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  await evaluateRules(evaluateSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
