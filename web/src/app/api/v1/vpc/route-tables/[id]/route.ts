import { routeTableParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { route } from "@/server/http/handler";
import { deleteRouteTable } from "@/server/vpc/resources";

type TParams = { id: string };

export const DELETE = route<TParams>(async (_request, params) => {
  await deleteRouteTable(routeTableParamSchema.parse(params).id);
  return new Response(null, { status: 204 });
});
