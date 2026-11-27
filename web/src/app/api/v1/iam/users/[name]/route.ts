import { nameParamSchema } from "@/server/iam/params";
import { deleteUser, getUser } from "@/server/iam/users";
import { route } from "@/server/http/handler";

type TParams = { name: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getUser(nameParamSchema.parse(params).name)));

/** Removes groups, policies and access keys first, then deletes the user. */
export const DELETE = route<TParams>(async (_request, params) => {
  await deleteUser(nameParamSchema.parse(params).name);
  return new Response(null, { status: 204 });
});
