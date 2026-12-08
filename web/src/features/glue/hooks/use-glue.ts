import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { athenaKeys } from "@/features/athena/query-keys";

import { deleteDatabaseApi, deleteTableApi, fetchCatalog, fetchTable, putDatabaseApi } from "../api/glue-api";
import { glueKeys } from "../query-keys";

export const useCatalog = () => useQuery({ queryKey: glueKeys.catalog(), queryFn: fetchCatalog });
export const useTable = (database: string, name: string) =>
  useQuery({ queryKey: glueKeys.table(database, name), queryFn: () => fetchTable(database, name), enabled: Boolean(database && name) });

/** The catalog is Athena's too: refresh both. */
export function useGlueMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: glueKeys.all }), client.invalidateQueries({ queryKey: athenaKeys.all })]),
  });
}

export const usePutDatabase = () => useGlueMutation(putDatabaseApi);
export const useDeleteDatabase = () => useGlueMutation(deleteDatabaseApi);
export const useDeleteTable = () => useGlueMutation(deleteTableApi);
