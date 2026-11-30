import { vpcParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { route } from "@/server/http/handler";
import { getTopology } from "@/server/vpc/topology";

type TParams = { id: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getTopology(vpcParamSchema.parse(params).id)));
