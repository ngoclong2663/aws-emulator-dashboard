import { queryBodySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { queryItems } from "@/server/dynamodb/items";
import { tableParamSchema } from "@/server/dynamodb/params";
import { readJson, route } from "@/server/http/handler";

export const POST = route<{ table: string }>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  return Response.json(await queryItems(table, queryBodySchema.parse(await readJson(request))));
});
