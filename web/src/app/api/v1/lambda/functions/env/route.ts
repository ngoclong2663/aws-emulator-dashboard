import { functionQuerySchema } from "@/features/lambda/schemas/lambda-schemas";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { getEnvironment } from "@/server/lambda/functions";

/** Values may be secrets: never stored. */
export const GET = route(async (request) => {
  const { name } = functionQuerySchema.parse(queryOf(request));
  return Response.json(await getEnvironment(name), NO_STORE);
});
