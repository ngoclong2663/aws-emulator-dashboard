import { attachPolicyBodySchema, detachPolicyBodySchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { attachGroupPolicies, detachGroupPolicy } from "@/server/iam/groups";
import { nameParamSchema } from "@/server/iam/params";

type TParams = { name: string };

export const POST = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await attachGroupPolicies(name, attachPolicyBodySchema.parse(await readJson(request)).policyArns);
  return new Response(null, { status: 204 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await detachGroupPolicy(name, detachPolicyBodySchema.parse(await readJson(request)).policyArn);
  return new Response(null, { status: 204 });
});
