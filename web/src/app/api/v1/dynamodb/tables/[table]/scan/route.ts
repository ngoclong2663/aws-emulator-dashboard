import { scanBodySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { scanItems } from "@/server/dynamodb/items";
import { tableParamSchema } from "@/server/dynamodb/params";
import { readJson, route } from "@/server/http/handler";

export const POST = route<{ table: string }>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  return Response.json(await scanItems(table, scanBodySchema.parse((await readJson(request)) ?? {})));
});
