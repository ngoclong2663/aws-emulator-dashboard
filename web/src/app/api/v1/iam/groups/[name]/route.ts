import { route } from "@/server/http/handler";
import { deleteGroup, getGroup } from "@/server/iam/groups";
import { nameParamSchema } from "@/server/iam/params";

type TParams = { name: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getGroup(nameParamSchema.parse(params).name)));

export const DELETE = route<TParams>(async (_request, params) => {
  await deleteGroup(nameParamSchema.parse(params).name);
  return new Response(null, { status: 204 });
});
