import { useMutation, useQuery } from "@tanstack/react-query";

import { countItemsApi, fetchTable } from "../api/dynamodb-api";
import { dynamodbKeys } from "../query-keys";

export function useTableDetails(table: string) {
  return useQuery({
    queryKey: dynamodbKeys.details(table),
    queryFn: () => fetchTable(table),
    refetchInterval: (query) => (query.state.data && query.state.data.status !== "ACTIVE" ? 2_000 : false),
  });
}

/** "Get live item count": a full Scan with Select COUNT (ItemCount is always 0 in the emulator). */
export function useLiveItemCount(table: string) {
  return useMutation({ mutationFn: () => countItemsApi(table) });
}
