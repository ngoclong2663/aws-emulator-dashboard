import { nameParamSchema } from "@/server/iam/params";
import { deleteRole, getRole } from "@/server/iam/roles";
import { route } from "@/server/http/handler";

type TParams = { name: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getRole(nameParamSchema.parse(params).name)));

/** Detaches policies and leaves instance profiles first, then deletes the role. */
export const DELETE = route<TParams>(async (_request, params) => {
  await deleteRole(nameParamSchema.parse(params).name);
  return new Response(null, { status: 204 });
});
