import { apiClient } from "@/lib/api-client";

import type { TPartitionsBody, TQueryBody, TSavedBody, TWorkgroupBody } from "../schemas/athena-schemas";
import type { TQuery, TQueryPage, TQueryState, TSavedQuery, TWorkgroup } from "../types";

export const fetchQueries = (workgroup: string) => apiClient.get<TQueryPage>("/athena/queries", workgroup ? { workgroup } : {});
export const fetchQuery = (id: string, next: string) => apiClient.get<TQuery>("/athena/queries/detail", next ? { id, next } : { id });
export const fetchWorkgroups = () => apiClient.get<{ workgroups: TWorkgroup[] }>("/athena/workgroups");
export const fetchSaved = () => apiClient.get<{ queries: TSavedQuery[] }>("/athena/saved-queries");

export const runQueryApi = (body: TQueryBody) => apiClient.post<{ id: string; state: TQueryState }>("/athena/queries", body);
export const stopQueryApi = (id: string) => apiClient.post<void>("/athena/queries/stop", { id });
export const putWorkgroupApi = (body: TWorkgroupBody) => apiClient.put<{ name: string }>("/athena/workgroups", body);
export const deleteWorkgroupApi = (name: string) => apiClient.delete<void>("/athena/workgroups", { query: { name } });
export const putSavedApi = (body: TSavedBody) => apiClient.put<{ id: string }>("/athena/saved-queries", body);
export const deleteSavedApi = (id: string) => apiClient.delete<void>("/athena/saved-queries", { query: { id } });
export const loadPartitionsApi = (body: TPartitionsBody) => apiClient.post<{ id: string; state: TQueryState }>("/athena/partitions/load", body);
export const cleanupApi = (workgroup: string) => apiClient.post<{ deleted: number }>("/athena/results/cleanup", { workgroup });
