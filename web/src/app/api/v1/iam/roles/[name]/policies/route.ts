import { attachPolicyBodySchema, detachPolicyBodySchema } from "@/features/iam/schemas/iam-schemas";
import { nameParamSchema } from "@/server/iam/params";
import { attachRolePolicies, detachRolePolicy } from "@/server/iam/roles";
import { readJson, route } from "@/server/http/handler";

type TParams = { name: string };

export const POST = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await attachRolePolicies(name, attachPolicyBodySchema.parse(await readJson(request)).policyArns);
  return new Response(null, { status: 204 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await detachRolePolicy(name, detachPolicyBodySchema.parse(await readJson(request)).policyArn);
  return new Response(null, { status: 204 });
});
