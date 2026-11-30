import { createGroupSchema, vpcParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { createGroup } from "@/server/vpc/resources";

type TParams = { id: string };

export const POST = route<TParams>(async (request, params) => {
  const { id } = vpcParamSchema.parse(params);
  const body = createGroupSchema.parse(await readJson(request));
  return Response.json(await createGroup(id, body), { status: 201 });
});
