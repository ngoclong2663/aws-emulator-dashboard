import { createSubnetSchema, vpcParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { createSubnet } from "@/server/vpc/create";

type TParams = { id: string };

export const POST = route<TParams>(async (request, params) => {
  const { id } = vpcParamSchema.parse(params);
  const body = createSubnetSchema.parse(await readJson(request));
  return Response.json(await createSubnet(id, body), { status: 201 });
});
