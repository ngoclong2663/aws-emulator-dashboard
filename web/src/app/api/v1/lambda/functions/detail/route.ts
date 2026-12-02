import { functionQuerySchema } from "@/features/lambda/schemas/lambda-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getFunction } from "@/server/lambda/functions";

export const GET = route(async (request) => {
  const { name } = functionQuerySchema.parse(queryOf(request));
  return Response.json(await getFunction(name));
});
