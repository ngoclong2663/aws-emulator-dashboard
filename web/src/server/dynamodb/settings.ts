import "server-only";

import { DescribeTimeToLiveCommand, ExecuteStatementCommand, UpdateTableCommand, UpdateTimeToLiveCommand } from "@aws-sdk/client-dynamodb";

import type { TCreateIndexBody, TTtlBody } from "@/features/dynamodb/schemas/dynamodb-schemas";
import type { TStatementResult, TStreamView, TTimeToLive } from "@/features/dynamodb/types";
import { getClients } from "@/server/emulator/clients";

import { itemToWire } from "./wire";

/** One index at a time: the table is UPDATING until it is built. */
export async function createIndex(table: string, body: TCreateIndexBody): Promise<void> {
  const { dynamodb } = await getClients();
  const keys = [{ ...body.partitionKey, role: "HASH" as const }, ...(body.sortKey ? [{ ...body.sortKey, role: "RANGE" as const }] : [])];
  await dynamodb.send(
    new UpdateTableCommand({
      TableName: table,
      AttributeDefinitions: keys.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
      GlobalSecondaryIndexUpdates: [
        {
          Create: {
            IndexName: body.name,
            KeySchema: keys.map((k) => ({ AttributeName: k.name, KeyType: k.role })),
            Projection: { ProjectionType: body.projection },
          },
        },
      ],
    }),
  );
}

export async function deleteIndex(table: string, name: string): Promise<void> {
  const { dynamodb } = await getClients();
  await dynamodb.send(new UpdateTableCommand({ TableName: table, GlobalSecondaryIndexUpdates: [{ Delete: { IndexName: name } }] }));
}

export async function getTtl(table: string): Promise<TTimeToLive> {
  const { dynamodb } = await getClients();
  const out = await dynamodb.send(new DescribeTimeToLiveCommand({ TableName: table }));
  return { status: out.TimeToLiveDescription?.TimeToLiveStatus ?? "DISABLED", attribute: out.TimeToLiveDescription?.AttributeName ?? null };
}

export async function setTtl(table: string, body: TTtlBody): Promise<void> {
  const { dynamodb } = await getClients();
  await dynamodb.send(new UpdateTimeToLiveCommand({ TableName: table, TimeToLiveSpecification: { Enabled: body.enabled, AttributeName: body.attribute } }));
}

/** Null turns the stream off. Changing the view type means turning it off first. */
export async function setStream(table: string, viewType: TStreamView | null): Promise<void> {
  const { dynamodb } = await getClients();
  const spec = viewType ? { StreamEnabled: true, StreamViewType: viewType } : { StreamEnabled: false };
  await dynamodb.send(new UpdateTableCommand({ TableName: table, StreamSpecification: spec }));
}

export async function setProtection(table: string, enabled: boolean): Promise<void> {
  const { dynamodb } = await getClients();
  await dynamodb.send(new UpdateTableCommand({ TableName: table, DeletionProtectionEnabled: enabled }));
}

/** PartiQL. It can also insert, update and delete. */
export async function executeStatement(statement: string, limit: number, nextToken: string | null): Promise<TStatementResult> {
  const { dynamodb } = await getClients();
  const out = await dynamodb.send(new ExecuteStatementCommand({ Statement: statement, Limit: limit, NextToken: nextToken ?? undefined }));
  return { items: (out.Items ?? []).map(itemToWire), nextToken: out.NextToken ?? null };
}
