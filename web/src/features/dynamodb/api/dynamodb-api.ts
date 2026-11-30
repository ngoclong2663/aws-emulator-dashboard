import { apiClient } from "@/lib/api-client";

import type { TCreateIndexBody, TCreateTableBody, TStatementBody, TTtlBody } from "../schemas/dynamodb-schemas";
import type { TItem, TItemsPage, TListTablesResponse, TQueryInput, TScanInput, TStatementResult, TStreamView, TTableDetails, TTimeToLive } from "../types";

const tablePath = (table: string) => `/dynamodb/tables/${encodeURIComponent(table)}`;

export const fetchTables = () => apiClient.get<TListTablesResponse>("/dynamodb/tables");
export const createTableApi = (body: TCreateTableBody) => apiClient.post<{ name: string }>("/dynamodb/tables", body);
export const fetchTable = (table: string) => apiClient.get<TTableDetails>(tablePath(table));
export const deleteTableApi = (table: string) => apiClient.delete<void>(tablePath(table));
export const countItemsApi = (table: string) => apiClient.post<{ count: number; countedAt: string }>(`${tablePath(table)}/count`);
export const scanItemsApi = (table: string, input: TScanInput) => apiClient.post<TItemsPage>(`${tablePath(table)}/scan`, input);
export const queryItemsApi = (table: string, input: TQueryInput) => apiClient.post<TItemsPage>(`${tablePath(table)}/query`, input);
export const putItemApi = (table: string, item: TItem) => apiClient.put<void>(`${tablePath(table)}/items`, { item });
export const deleteItemsApi = (table: string, keys: TItem[]) =>
  apiClient.delete<{ deleted: number }>(`${tablePath(table)}/items`, { body: { keys } });

export const createIndexApi = (table: string, body: TCreateIndexBody) => apiClient.post<{ name: string }>(`${tablePath(table)}/indexes`, body);
export const deleteIndexApi = (table: string, name: string) => apiClient.delete<void>(`${tablePath(table)}/indexes`, { query: { name } });
export const fetchTtl = (table: string) => apiClient.get<TTimeToLive>(`${tablePath(table)}/ttl`);
export const setTtlApi = (table: string, body: TTtlBody) => apiClient.put<void>(`${tablePath(table)}/ttl`, body);
export const setStreamApi = (table: string, viewType: TStreamView | null) => apiClient.put<void>(`${tablePath(table)}/stream`, { viewType });
export const setProtectionApi = (table: string, enabled: boolean) => apiClient.put<void>(`${tablePath(table)}/protection`, { enabled });
export const executeStatementApi = (body: TStatementBody) => apiClient.post<TStatementResult>("/dynamodb/partiql", body);
