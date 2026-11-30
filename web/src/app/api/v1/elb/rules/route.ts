import { createRuleSchema, ruleArnSchema, updateRuleSchema } from "@/features/elb/schemas/rule-schemas";
import { createRule, deleteRule, updateRule } from "@/server/elb/rule-writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const POST = route(async (request) => Response.json(await createRule(createRuleSchema.parse(await readJson(request))), { status: 201 }));

/** Its conditions and action. Its priority changes with the order. */
export const PUT = route(async (request) => {
  const { arn } = ruleArnSchema.parse(queryOf(request));
  await updateRule(arn, updateRuleSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteRule(ruleArnSchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
