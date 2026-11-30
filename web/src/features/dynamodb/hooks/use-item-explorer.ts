import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { queryItemsApi, scanItemsApi } from "../api/dynamodb-api";
import { columnsFor, keyId, keyOf } from "../lib/attribute-values";
import { dynamodbKeys, type TExploreRequest } from "../query-keys";
import type { TItem, TSortOperator, TTableDetails } from "../types";

const PAGE_SIZE = 50;

/** Items stay readable and writable while an index is created or a setting changes (measured). */
export const canExplore = (details: TTableDetails | undefined) => details?.status === "ACTIVE" || details?.status === "UPDATING";

export type TExploreForm = {
  mode: "scan" | "query";
  indexName: string; // "" = the table itself
  partitionValue: string;
  sortOperator: TSortOperator | "none";
  sortValue: string;
  sortValue2: string;
  descending: boolean;
};

const EMPTY_FORM: TExploreForm = {
  mode: "scan",
  indexName: "",
  partitionValue: "",
  sortOperator: "none",
  sortValue: "",
  sortValue2: "",
  descending: false,
};

function toRequest(form: TExploreForm): TExploreRequest {
  const indexName = form.indexName || undefined;
  if (form.mode === "scan") return { mode: "scan", input: { indexName, limit: PAGE_SIZE } };
  return {
    mode: "query",
    input: {
      indexName,
      partitionValue: form.partitionValue,
      sort: form.sortOperator === "none" ? undefined : { operator: form.sortOperator, value: form.sortValue, value2: form.sortValue2 || undefined },
      descending: form.descending,
      limit: PAGE_SIZE,
    },
  };
}

/**
 * The "Explore items" panel: a Scan or Query form, the submitted request (what the results show),
 * paged results with LastEvaluatedKey, and row selection.
 */
export function useItemExplorer(table: string, details: TTableDetails | undefined) {
  const [formState, setForm] = useState<TExploreForm>(EMPTY_FORM);
  const [lastSubmitted, setSubmitted] = useState<TExploreRequest>(() => toRequest(EMPTY_FORM));
  const [selected, setSelected] = useState<Record<string, TItem>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // An index deleted meanwhile falls back to the table.
  const exists = (name: string | undefined) => !name || !details || details.indexes.some((i) => i.name === name);
  const form = exists(formState.indexName) ? formState : { ...formState, indexName: "" };
  const submitted = exists(lastSubmitted.input.indexName) ? lastSubmitted : toRequest(EMPTY_FORM);

  const index = details?.indexes.find((i) => i.name === form.indexName);
  const partitionKey = index?.partitionKey ?? details?.partitionKey;
  const sortKey = index ? index.sortKey : (details?.sortKey ?? null);

  // Selection and edits always use the table's own primary key, even when browsing an index.
  const tableKeys = useMemo(() => (details ? [details.partitionKey, details.sortKey] : []), [details]);

  const results = useInfiniteQuery({
    queryKey: dynamodbKeys.items(table, submitted),
    queryFn: ({ pageParam }) =>
      submitted.mode === "scan"
        ? scanItemsApi(table, { ...submitted.input, startKey: pageParam })
        : queryItemsApi(table, { ...submitted.input, startKey: pageParam }),
    initialPageParam: null as TItem | null,
    getNextPageParam: (last) => last.lastKey ?? undefined,
    enabled: canExplore(details),
  });

  const items = useMemo(() => results.data?.pages.flatMap((p) => p.items) ?? [], [results.data]);
  const scanned = useMemo(() => results.data?.pages.reduce((sum, p) => sum + p.scannedCount, 0) ?? 0, [results.data]);
  const { columns, hidden } = useMemo(() => columnsFor(items, tableKeys), [items, tableKeys]);

  const update = (patch: Partial<TExploreForm>) => setForm((current) => ({ ...current, ...patch }));

  const run = () => {
    if (form.mode === "query" && !form.partitionValue.trim()) {
      setFormError(`Enter a value for ${partitionKey?.name ?? "the partition key"}`);
      return;
    }
    if (form.mode === "query" && form.sortOperator !== "none" && (!form.sortValue || (form.sortOperator === "between" && !form.sortValue2))) {
      setFormError("Enter the sort key value, or set the condition to None");
      return;
    }
    setFormError(null);
    setSelected({});
    setSubmitted(toRequest(form));
  };

  const reset = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setSelected({});
    setSubmitted(toRequest(EMPTY_FORM));
  };

  const idOf = (item: TItem) => keyId(item, tableKeys);
  const toggle = (item: TItem) =>
    setSelected((current) => {
      const id = idOf(item);
      const next = { ...current };
      if (next[id]) delete next[id];
      else next[id] = item;
      return next;
    });
  const allSelected = items.length > 0 && items.every((item) => selected[idOf(item)]);
  const toggleAll = () => setSelected(allSelected ? {} : Object.fromEntries(items.map((item) => [idOf(item), item])));
  const selectedItems = Object.values(selected);

  return {
    form,
    update,
    run,
    reset,
    formError,
    submitted,
    partitionKey,
    sortKey,
    results,
    items,
    scanned,
    columns,
    hiddenColumns: hidden,
    tableKeys,
    idOf,
    selected,
    selectedItems,
    selectedKeys: selectedItems.map((item) => keyOf(item, tableKeys)),
    toggle,
    toggleAll,
    allSelected,
    someSelected: !allSelected && selectedItems.length > 0,
    clearSelection: () => setSelected({}),
  };
}

export type TItemExplorer = ReturnType<typeof useItemExplorer>;
