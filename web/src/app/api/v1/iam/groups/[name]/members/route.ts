import { memberBodySchema } from "@/features/iam/schemas/iam-schemas";
import { readJson, route } from "@/server/http/handler";
import { addMember, removeMember } from "@/server/iam/groups";
import { nameParamSchema } from "@/server/iam/params";

type TParams = { name: string };

export const POST = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await addMember(name, memberBodySchema.parse(await readJson(request)).userName);
  return new Response(null, { status: 204 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { name } = nameParamSchema.parse(params);
  await removeMember(name, memberBodySchema.parse(await readJson(request)).userName);
  return new Response(null, { status: 204 });
});
