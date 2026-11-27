import { useMutation, useQueryClient } from "@tanstack/react-query";

import { deleteItemsApi, putItemApi } from "../api/dynamodb-api";
import { dynamodbKeys } from "../query-keys";
import type { TItem } from "../types";

export function usePutItem(table: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (item: TItem) => putItemApi(table, item),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...dynamodbKeys.table(table), "items"] }),
  });
}

export function useDeleteItems(table: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keys: TItem[]) => deleteItemsApi(table, keys),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...dynamodbKeys.table(table), "items"] }),
  });
}
