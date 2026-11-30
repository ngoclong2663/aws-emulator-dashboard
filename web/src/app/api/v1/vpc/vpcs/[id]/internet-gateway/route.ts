import { createRouteTableSchema, vpcParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { createInternetGateway } from "@/server/vpc/create";

type TParams = { id: string };

export const POST = route<TParams>(async (request, params) => {
  const { id } = vpcParamSchema.parse(params);
  const body = createRouteTableSchema.parse(await readJson(request));
  return Response.json(await createInternetGateway(id, body.name), { status: 201 });
});
