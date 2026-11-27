import "server-only";

import {
  BatchWriteItemCommand,
  PutItemCommand,
  QueryCommand,
  ScanCommand,
  type AttributeValue,
} from "@aws-sdk/client-dynamodb";
import type { z } from "zod";

import type { queryBodySchema, scanBodySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import type { TItem, TItemsPage, TKeyAttribute } from "@/features/dynamodb/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { getTable } from "./tables";
import { itemFromWire, itemToWire } from "./wire";

function keyValue(attr: TKeyAttribute, raw: string): AttributeValue {
  if (attr.type === "N") {
    if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw.trim())) {
      throw new ApiError(400, "VALIDATION_FAILED", `${attr.name} is a number key: enter a number`);
    }
    return { N: raw.trim() };
  }
  if (attr.type === "B") return { B: new Uint8Array(Buffer.from(raw, "base64")) };
  return { S: raw };
}

function toPage(out: { Items?: Record<string, AttributeValue>[]; Count?: number; ScannedCount?: number; LastEvaluatedKey?: Record<string, AttributeValue> }): TItemsPage {
  return {
    items: (out.Items ?? []).map(itemToWire),
    count: out.Count ?? 0,
    scannedCount: out.ScannedCount ?? 0,
    lastKey: out.LastEvaluatedKey ? itemToWire(out.LastEvaluatedKey) : null,
  };
}

export async function scanItems(table: string, input: z.infer<typeof scanBodySchema>): Promise<TItemsPage> {
  const { dynamodb } = await getClients();
  const out = await dynamodb.send(
    new ScanCommand({
      TableName: table,
      IndexName: input.indexName,
      Limit: input.limit,
      ExclusiveStartKey: input.startKey ? itemFromWire(input.startKey as TItem) : undefined,
    }),
  );
  return toPage(out);
}

export async function queryItems(table: string, input: z.infer<typeof queryBodySchema>): Promise<TItemsPage> {
  const { dynamodb } = await getClients();
  const details = await getTable(table);
  const index = input.indexName ? details.indexes.find((i) => i.name === input.indexName) : undefined;
  if (input.indexName && !index) throw new ApiError(404, "INDEX_NOT_FOUND", `The index ${input.indexName} does not exist`);
  const pk = index?.partitionKey ?? details.partitionKey;
  const sk = index ? index.sortKey : details.sortKey;

  // Placeholders for every name and value: reserved keywords (status, name, total…) are enforced.
  const names: Record<string, string> = { "#pk": pk.name };
  const values: Record<string, AttributeValue> = { ":pk": keyValue(pk, input.partitionValue) };
  let condition = "#pk = :pk";

  if (input.sort) {
    if (!sk) throw new ApiError(400, "VALIDATION_FAILED", "This table or index has no sort key");
    names["#sk"] = sk.name;
    values[":sk"] = keyValue(sk, input.sort.value);
    const { operator } = input.sort;
    if (operator === "begins_with") condition += " AND begins_with(#sk, :sk)";
    else if (operator === "between") {
      values[":sk2"] = keyValue(sk, input.sort.value2 ?? "");
      condition += " AND #sk BETWEEN :sk AND :sk2";
    } else condition += ` AND #sk ${operator} :sk`;
  }

  const out = await dynamodb.send(
    new QueryCommand({
      TableName: table,
      IndexName: input.indexName,
      KeyConditionExpression: condition,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ScanIndexForward: !input.descending,
      Limit: input.limit,
      ExclusiveStartKey: input.startKey ? itemFromWire(input.startKey as TItem) : undefined,
    }),
  );
  return toPage(out);
}

export async function putItem(table: string, item: TItem): Promise<void> {
  const { dynamodb } = await getClients();
  const details = await getTable(table);
  for (const key of [details.partitionKey, details.sortKey]) {
    if (!key) continue;
    const value = item[key.name];
    if (!value || !(key.type in value)) {
      throw new ApiError(400, "MISSING_KEY", `The item needs ${key.name} as type ${key.type}`, { attribute: key.name, type: key.type });
    }
  }
  await dynamodb.send(new PutItemCommand({ TableName: table, Item: itemFromWire(item) }));
}

/** Deletes items by primary key, 25 per BatchWriteItem, retrying unprocessed keys once. */
export async function deleteItems(table: string, keys: TItem[]): Promise<{ deleted: number }> {
  const { dynamodb } = await getClients();
  let deleted = 0;
  for (let i = 0; i < keys.length; i += 25) {
    const batch = keys.slice(i, i + 25).map((key) => ({ DeleteRequest: { Key: itemFromWire(key) } }));
    let request: Record<string, typeof batch> | undefined = { [table]: batch };
    for (let attempt = 0; attempt < 3 && request && Object.keys(request).length > 0; attempt += 1) {
      const out = await dynamodb.send(new BatchWriteItemCommand({ RequestItems: request }));
      const left = (out.UnprocessedItems?.[table] ?? []) as typeof batch;
      deleted += (request[table]?.length ?? 0) - left.length;
      request = left.length ? { [table]: left } : undefined;
    }
  }
  return { deleted };
}
