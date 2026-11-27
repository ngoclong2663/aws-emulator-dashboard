import "server-only";

import {
  CreateTableCommand,
  DeleteTableCommand,
  DescribeTableCommand,
  ListTablesCommand,
  ScanCommand,
  type AttributeDefinition,
  type KeySchemaElement,
  type TableDescription,
} from "@aws-sdk/client-dynamodb";

import type { TCreateTableBody } from "@/features/dynamodb/schemas/dynamodb-schemas";
import type { TIndexSummary, TKeyAttribute, TKeyType, TTableDetails, TTableSummary } from "@/features/dynamodb/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

function keyAttr(schema: KeySchemaElement[] | undefined, defs: AttributeDefinition[] | undefined, role: "HASH" | "RANGE"): TKeyAttribute | null {
  const element = schema?.find((k) => k.KeyType === role);
  if (!element?.AttributeName) return null;
  const type = (defs?.find((d) => d.AttributeName === element.AttributeName)?.AttributeType ?? "S") as TKeyType;
  return { name: element.AttributeName, type };
}

function summarize(table: TableDescription): TTableSummary {
  return {
    name: table.TableName ?? "",
    status: table.TableStatus ?? "UNKNOWN",
    partitionKey: keyAttr(table.KeySchema, table.AttributeDefinitions, "HASH") ?? { name: "?", type: "S" },
    sortKey: keyAttr(table.KeySchema, table.AttributeDefinitions, "RANGE"),
    indexCount: (table.GlobalSecondaryIndexes?.length ?? 0) + (table.LocalSecondaryIndexes?.length ?? 0),
    billingMode: table.BillingModeSummary?.BillingMode ?? (table.ProvisionedThroughput?.ReadCapacityUnits ? "PROVISIONED" : "PAY_PER_REQUEST"),
    createdAt: table.CreationDateTime?.toISOString() ?? null,
  };
}

export async function describeTableRaw(table: string): Promise<TableDescription> {
  const { dynamodb } = await getClients();
  const result = await dynamodb.send(new DescribeTableCommand({ TableName: table }));
  if (!result.Table) throw new ApiError(404, "TABLE_NOT_FOUND", "The table does not exist");
  return result.Table;
}

export async function listTables(): Promise<TTableSummary[]> {
  const { dynamodb } = await getClients();
  const names: string[] = [];
  let start: string | undefined;
  do {
    const page = await dynamodb.send(new ListTablesCommand({ ExclusiveStartTableName: start, Limit: 100 }));
    names.push(...(page.TableNames ?? []));
    start = page.LastEvaluatedTableName;
  } while (start);

  const tables = await Promise.all(
    names.map((name) =>
      describeTableRaw(name)
        .then(summarize)
        // A table deleted between List and Describe is simply skipped.
        .catch(() => null),
    ),
  );
  return tables.filter((t): t is TTableSummary => t !== null).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTable(table: string): Promise<TTableDetails> {
  const raw = await describeTableRaw(table);
  const defs = raw.AttributeDefinitions;
  const indexes: TIndexSummary[] = [
    ...(raw.GlobalSecondaryIndexes ?? []).map((g) => ({
      name: g.IndexName ?? "",
      kind: "GSI" as const,
      status: g.IndexStatus ?? null,
      partitionKey: keyAttr(g.KeySchema, defs, "HASH") ?? { name: "?", type: "S" as const },
      sortKey: keyAttr(g.KeySchema, defs, "RANGE"),
      projection: g.Projection?.ProjectionType ?? "ALL",
    })),
    ...(raw.LocalSecondaryIndexes ?? []).map((l) => ({
      name: l.IndexName ?? "",
      kind: "LSI" as const,
      status: null,
      partitionKey: keyAttr(l.KeySchema, defs, "HASH") ?? { name: "?", type: "S" as const },
      sortKey: keyAttr(l.KeySchema, defs, "RANGE"),
      projection: l.Projection?.ProjectionType ?? "ALL",
    })),
  ];
  return {
    ...summarize(raw),
    arn: raw.TableArn ?? null,
    indexes,
    streamEnabled: raw.StreamSpecification?.StreamEnabled ?? false,
    streamViewType: raw.StreamSpecification?.StreamViewType ?? null,
    deletionProtection: raw.DeletionProtectionEnabled ?? false,
  };
}

export async function createTable(body: TCreateTableBody): Promise<void> {
  const { dynamodb } = await getClients();
  const keys = [{ ...body.partitionKey, role: "HASH" as const }, ...(body.sortKey ? [{ ...body.sortKey, role: "RANGE" as const }] : [])];
  await dynamodb.send(
    new CreateTableCommand({
      TableName: body.name,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: keys.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
      KeySchema: keys.map((k) => ({ AttributeName: k.name, KeyType: k.role })),
    }),
  );
}

export async function deleteTable(table: string): Promise<void> {
  const { dynamodb } = await getClients();
  await dynamodb.send(new DeleteTableCommand({ TableName: table }));
}

/**
 * Counts items with Scan + Select COUNT. DescribeTable's ItemCount is always 0 in the
 * emulator (AWS refreshes it only every ~6 hours), so this is the only reliable count.
 */
export async function countItems(table: string): Promise<{ count: number; countedAt: string }> {
  const { dynamodb } = await getClients();
  let count = 0;
  let start: Record<string, import("@aws-sdk/client-dynamodb").AttributeValue> | undefined;
  do {
    const page = await dynamodb.send(new ScanCommand({ TableName: table, Select: "COUNT", ExclusiveStartKey: start }));
    count += page.Count ?? 0;
    start = page.LastEvaluatedKey;
  } while (start);
  return { count, countedAt: new Date().toISOString() };
}
