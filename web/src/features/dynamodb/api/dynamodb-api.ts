import { apiClient } from "@/lib/api-client";

import type { TCreateTableBody } from "../schemas/dynamodb-schemas";
import type { TItem, TItemsPage, TListTablesResponse, TQueryInput, TScanInput, TTableDetails } from "../types";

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
