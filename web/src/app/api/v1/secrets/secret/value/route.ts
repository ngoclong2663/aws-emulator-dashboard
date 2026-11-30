import { putValueSchema, secretQuerySchema, secretValueQuerySchema } from "@/features/secrets/schemas/secrets-schemas";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { getSecretValue, putSecretValue } from "@/server/secrets/secrets";

export const GET = route(async (request) => {
  const { id, stage } = secretValueQuerySchema.parse(queryOf(request));
  return Response.json(await getSecretValue(id, stage), NO_STORE);
});

export const PUT = route(async (request) => {
  const { id } = secretQuerySchema.parse(queryOf(request));
  return Response.json(await putSecretValue(id, putValueSchema.parse(await readJson(request)).value));
});
