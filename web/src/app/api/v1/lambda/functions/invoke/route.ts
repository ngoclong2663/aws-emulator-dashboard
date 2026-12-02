import { functionQuerySchema, invokeSchema } from "@/features/lambda/schemas/lambda-schemas";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { invokeFunction } from "@/server/lambda/deploy";

/** The result may hold what the function read: never stored. */
export const POST = route(async (request) => {
  const { name } = functionQuerySchema.parse(queryOf(request));
  const { event } = invokeSchema.parse(await readJson(request));
  return Response.json(await invokeFunction(name, event), NO_STORE);
});
