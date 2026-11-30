import { groupParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { route } from "@/server/http/handler";
import { deleteGroup } from "@/server/vpc/resources";

type TParams = { id: string };

export const DELETE = route<TParams>(async (_request, params) => {
  await deleteGroup(groupParamSchema.parse(params).id);
  return new Response(null, { status: 204 });
});
