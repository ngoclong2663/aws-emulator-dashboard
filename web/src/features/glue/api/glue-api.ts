import { apiClient } from "@/lib/api-client";

import type { TDatabaseBody } from "../schemas/glue-schemas";
import type { TCatalog, TTable } from "../types";

export const fetchCatalog = () => apiClient.get<TCatalog>("/glue/catalog");
export const fetchTable = (database: string, name: string) => apiClient.get<TTable>("/glue/tables/detail", { database, name });

export const putDatabaseApi = (body: TDatabaseBody) => apiClient.put<{ name: string }>("/glue/databases", body);
export const deleteDatabaseApi = (name: string) => apiClient.delete<void>("/glue/databases", { query: { name } });
export const deleteTableApi = ({ database, name }: { database: string; name: string }) => apiClient.delete<void>("/glue/tables", { query: { database, name } });
