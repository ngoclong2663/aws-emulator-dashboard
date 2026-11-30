import { vpcParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { route } from "@/server/http/handler";
import { deleteNext } from "@/server/vpc/delete";

type TParams = { id: string };

/** Deletes the next layer of the VPC: call again until `done`. */
export const POST = route<TParams>(async (_request, params) => Response.json(await deleteNext(vpcParamSchema.parse(params).id)));
