import { setRouteTableSchema, subnetParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { setRouteTable } from "@/server/vpc/resources";

type TParams = { id: string };

export const PUT = route<TParams>(async (request, params) => {
  const { id } = subnetParamSchema.parse(params);
  await setRouteTable(id, setRouteTableSchema.parse(await readJson(request)).routeTableId);
  return new Response(null, { status: 204 });
});
