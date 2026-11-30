import { createSecretSchema, listSecretsQuerySchema } from "@/features/secrets/schemas/secrets-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { createSecret, listSecrets } from "@/server/secrets/secrets";

export const GET = route(async (request) => {
  const { includeDeleted } = listSecretsQuerySchema.parse(queryOf(request));
  return Response.json({ secrets: await listSecrets(includeDeleted === "true") });
});

export const POST = route(async (request) => {
  const body = createSecretSchema.parse(await readJson(request));
  return Response.json(await createSecret(body), { status: 201 });
});
