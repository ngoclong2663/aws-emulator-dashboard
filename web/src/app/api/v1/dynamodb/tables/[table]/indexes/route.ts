import { createIndexSchema, indexQuerySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { tableParamSchema } from "@/server/dynamodb/params";
import { createIndex, deleteIndex } from "@/server/dynamodb/settings";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

type TParams = { table: string };

export const POST = route<TParams>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  const body = createIndexSchema.parse(await readJson(request));
  await createIndex(table, body);
  return Response.json({ name: body.name }, { status: 201 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  await deleteIndex(table, indexQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
