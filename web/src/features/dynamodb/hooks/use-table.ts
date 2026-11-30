import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { countItemsApi, fetchTable, fetchTtl } from "../api/dynamodb-api";
import { dynamodbKeys } from "../query-keys";
import type { TTableDetails } from "../types";

/** A new index keeps building after the table is ACTIVE again (measured). */
const isSettling = (t: TTableDetails | undefined) =>
  t !== undefined && (t.status !== "ACTIVE" || t.indexes.some((i) => i.status !== null && i.status !== "ACTIVE"));

export function useTableDetails(table: string) {
  return useQuery({
    queryKey: dynamodbKeys.details(table),
    queryFn: () => fetchTable(table),
    refetchInterval: (query) => (isSettling(query.state.data) ? 2_000 : false),
  });
}

/** "Get live item count": a full Scan with Select COUNT (ItemCount is always 0 in the emulator). */
export function useLiveItemCount(table: string) {
  return useMutation({ mutationFn: () => countItemsApi(table) });
}

export const useTtl = (table: string) => useQuery({ queryKey: dynamodbKeys.ttl(table), queryFn: () => fetchTtl(table) });

/** A change of settings: refreshes the table and the list. */
export function useTableMutation<TInput, TResult>(table: string, mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: dynamodbKeys.details(table) }),
        queryClient.invalidateQueries({ queryKey: dynamodbKeys.ttl(table) }),
        queryClient.invalidateQueries({ queryKey: dynamodbKeys.tables() }),
      ]),
  });
}
