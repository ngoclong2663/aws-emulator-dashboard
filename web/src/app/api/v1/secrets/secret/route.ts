import { deleteSecretSchema, secretQuerySchema, updateSecretSchema } from "@/features/secrets/schemas/secrets-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { deleteSecret, getSecret, updateSecret } from "@/server/secrets/secrets";

/** Names contain slashes, so the name or ARN travels as ?id=. */
export const GET = route(async (request) => Response.json(await getSecret(secretQuerySchema.parse(queryOf(request)).id)));

export const PATCH = route(async (request) => {
  const { id } = secretQuerySchema.parse(queryOf(request));
  await updateSecret(id, updateSecretSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const { id } = secretQuerySchema.parse(queryOf(request));
  return Response.json(await deleteSecret(id, deleteSecretSchema.parse(await readJson(request))));
});
