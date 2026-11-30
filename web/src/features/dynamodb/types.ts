/** Shapes returned by `/api/v1/dynamodb/...`. Mirrors the contract in pdm/epic2_dynamodb_explorer. */

export type TKeyType = "S" | "N" | "B";
export type TKeyAttribute = { name: string; type: TKeyType };

/**
 * An attribute value in DynamoDB JSON, as on the wire. Binary values (B, BS) are base64 strings.
 * Example: { "S": "cust#1" }, { "N": "42.5" }, { "M": { "ok": { "BOOL": true } } }
 */
export type TAttributeValue =
  | { S: string }
  | { N: string }
  | { B: string }
  | { BOOL: boolean }
  | { NULL: true }
  | { SS: string[] }
  | { NS: string[] }
  | { BS: string[] }
  | { L: TAttributeValue[] }
  | { M: Record<string, TAttributeValue> };

export type TItem = Record<string, TAttributeValue>;

export type TIndexSummary = {
  name: string;
  kind: "GSI" | "LSI";
  status: string | null;
  partitionKey: TKeyAttribute;
  sortKey: TKeyAttribute | null;
  projection: string;
};

export type TTableSummary = {
  name: string;
  status: string;
  partitionKey: TKeyAttribute;
  sortKey: TKeyAttribute | null;
  indexCount: number;
  billingMode: string;
  createdAt: string | null;
};

export type TTableDetails = TTableSummary & {
  arn: string | null;
  indexes: TIndexSummary[];
  streamEnabled: boolean;
  streamViewType: string | null;
  deletionProtection: boolean;
};

export type TListTablesResponse = { tables: TTableSummary[] };

export type TItemsPage = {
  items: TItem[];
  count: number;
  scannedCount: number;
  lastKey: TItem | null;
};

export type TSortOperator = "=" | "<" | "<=" | ">" | ">=" | "begins_with" | "between";

export type TQueryInput = {
  indexName?: string;
  partitionValue: string;
  sort?: { operator: TSortOperator; value: string; value2?: string };
  descending?: boolean;
  limit?: number;
  startKey?: TItem | null;
};

export type TScanInput = {
  indexName?: string;
  limit?: number;
  startKey?: TItem | null;
};

export type TTimeToLive = { status: string; attribute: string | null };
export type TStreamView = "KEYS_ONLY" | "NEW_IMAGE" | "OLD_IMAGE" | "NEW_AND_OLD_IMAGES";
export type TStatementResult = { items: TItem[]; nextToken: string | null };
