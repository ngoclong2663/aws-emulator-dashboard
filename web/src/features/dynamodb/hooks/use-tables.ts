import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createTableApi, deleteTableApi, fetchTables } from "../api/dynamodb-api";
import { dynamodbKeys } from "../query-keys";
import type { TCreateTableBody } from "../schemas/dynamodb-schemas";

/** Polls while any table is CREATING / UPDATING / DELETING, so statuses settle on screen. */
export function useTables() {
  return useQuery({
    queryKey: dynamodbKeys.tables(),
    queryFn: fetchTables,
    refetchInterval: (query) => (query.state.data?.tables.some((t) => t.status !== "ACTIVE") ? 2_000 : false),
  });
}

export function useTablesScreen() {
  const query = useTables();
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const tables = useMemo(() => query.data?.tables ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? tables.filter((t) => t.name.toLowerCase().includes(needle)) : tables;
  }, [tables, filter]);
  const selected = tables.find((t) => t.name === selectedName) ?? null;
  return { ...query, tables, visible, filter, setFilter, selected, setSelectedName };
}

export function useCreateTable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: TCreateTableBody) => createTableApi(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: dynamodbKeys.tables() }),
  });
}

export function useDeleteTable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (table: string) => deleteTableApi(table),
    onSuccess: (_data, table) => {
      queryClient.removeQueries({ queryKey: dynamodbKeys.table(table) });
      return queryClient.invalidateQueries({ queryKey: dynamodbKeys.tables() });
    },
  });
}
