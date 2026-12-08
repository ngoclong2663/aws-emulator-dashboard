import { ruleQuerySchema, ruleSchema } from "@/features/config/schemas/config-schemas";
import { listRules } from "@/server/config/rules";
import { deleteRule, putRule } from "@/server/config/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ rules: await listRules() }));

export const PUT = route(async (request) => Response.json(await putRule(ruleSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteRule(ruleQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
