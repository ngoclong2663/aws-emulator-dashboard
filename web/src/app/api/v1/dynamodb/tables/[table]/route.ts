import { tableParamSchema } from "@/server/dynamodb/params";
import { deleteTable, getTable } from "@/server/dynamodb/tables";
import { route } from "@/server/http/handler";

type TParams = { table: string };

export const GET = route<TParams>(async (_request, params) => {
  const { table } = tableParamSchema.parse(params);
  return Response.json(await getTable(table));
});

export const DELETE = route<TParams>(async (_request, params) => {
  const { table } = tableParamSchema.parse(params);
  await deleteTable(table);
  return new Response(null, { status: 204 });
});
