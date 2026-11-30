import { createRuleSchema, groupParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { createRule } from "@/server/vpc/resources";

type TParams = { id: string };

export const POST = route<TParams>(async (request, params) => {
  const { id } = groupParamSchema.parse(params);
  const body = createRuleSchema.parse(await readJson(request));
  return Response.json(await createRule(id, body), { status: 201 });
});
