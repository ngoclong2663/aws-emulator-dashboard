import type { TQueryInput, TScanInput } from "./types";

export type TExploreRequest = { mode: "scan"; input: TScanInput } | { mode: "query"; input: TQueryInput };

export const dynamodbKeys = {
  all: ["dynamodb"] as const,
  tables: () => [...dynamodbKeys.all, "tables"] as const,
  table: (table: string) => [...dynamodbKeys.all, "table", table] as const,
  details: (table: string) => [...dynamodbKeys.table(table), "details"] as const,
  ttl: (table: string) => [...dynamodbKeys.table(table), "ttl"] as const,
  items: (table: string, request: TExploreRequest) => [...dynamodbKeys.table(table), "items", request] as const,
};
