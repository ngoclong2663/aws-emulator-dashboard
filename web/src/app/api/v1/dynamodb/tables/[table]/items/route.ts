import { deleteItemsBodySchema, putItemBodySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import type { TItem } from "@/features/dynamodb/types";
import { deleteItems, putItem } from "@/server/dynamodb/items";
import { tableParamSchema } from "@/server/dynamodb/params";
import { readJson, route } from "@/server/http/handler";

type TParams = { table: string };

/** Creates or replaces one item (PutItem). */
export const PUT = route<TParams>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  const { item } = putItemBodySchema.parse(await readJson(request));
  await putItem(table, item as TItem);
  return new Response(null, { status: 204 });
});

/** Deletes items by primary key (BatchWriteItem, 25 at a time). */
export const DELETE = route<TParams>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  const { keys } = deleteItemsBodySchema.parse(await readJson(request));
  return Response.json(await deleteItems(table, keys as TItem[]));
});
