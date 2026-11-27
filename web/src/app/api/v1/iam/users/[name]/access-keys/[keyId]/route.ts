import { accessKeyStatusSchema } from "@/features/iam/schemas/iam-schemas";
import { keyParamSchema } from "@/server/iam/params";
import { deleteAccessKey, updateAccessKey } from "@/server/iam/users";
import { readJson, route } from "@/server/http/handler";

type TParams = { name: string; keyId: string };

export const PATCH = route<TParams>(async (request, params) => {
  const { name, keyId } = keyParamSchema.parse(params);
  await updateAccessKey(name, keyId, accessKeyStatusSchema.parse(await readJson(request)).status);
  return new Response(null, { status: 204 });
});

export const DELETE = route<TParams>(async (_request, params) => {
  const { name, keyId } = keyParamSchema.parse(params);
  await deleteAccessKey(name, keyId);
  return new Response(null, { status: 204 });
});
