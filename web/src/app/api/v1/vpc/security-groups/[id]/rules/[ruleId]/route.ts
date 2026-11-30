import { directionQuerySchema, ruleParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { deleteRule } from "@/server/vpc/resources";

type TParams = { id: string; ruleId: string };

export const DELETE = route<TParams>(async (request, params) => {
  const { id, ruleId } = ruleParamSchema.parse(params);
  await deleteRule(id, ruleId, directionQuerySchema.parse(queryOf(request)).direction);
  return new Response(null, { status: 204 });
});
