"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

import { canExplore, useItemExplorer } from "../hooks/use-item-explorer";
import { useTableDetails } from "../hooks/use-table";
import type { TItem } from "../types";
import { DeleteItemsDialog } from "./DeleteItemsDialog";
import { DeleteTableDialog } from "./DeleteTableDialog";
import { ItemEditorDialog } from "./ItemEditorDialog";
import { ItemQueryForm } from "./ItemQueryForm";
import { ItemsTable } from "./ItemsTable";
import { TableOverview } from "./TableOverview";

export function TableScreen({ table }: { table: string }) {
  const router = useRouter();
  const details = useTableDetails(table);
  const explorer = useItemExplorer(table, details.data);
  const [editing, setEditing] = useState<TItem | null | undefined>(undefined);
  const [deleteKeys, setDeleteKeys] = useState<TItem[] | null>(null);
  const [deleteTableOpen, setDeleteTableOpen] = useState(false);

  const error = details.error;
  const notFound = error instanceof ApiClientError && error.code === "TABLE_NOT_FOUND";
  const unavailable = error instanceof ApiClientError && error.status === 503;
  const { results } = explorer;
  const d = details.data;
  const ready = canExplore(d);

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon DynamoDB", href: "/dynamodb" }, { label: "Tables", href: "/dynamodb" }, { label: table }]} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 truncate text-2xl leading-8 font-bold">{table}</h1>
        <ConsoleButton onClick={() => setDeleteTableOpen(true)} disabled={!d}>
          Delete table
        </ConsoleButton>
      </div>

      {notFound ? (
        <ConsoleAlert type="error" title={`Table ${table} doesn't exist`} action={<ConsoleButton onClick={() => router.push("/dynamodb")}>Go to tables</ConsoleButton>}>
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : unavailable ? (
        <EmulatorUnavailable message={error.message} onRetry={() => details.refetch()} isRetrying={details.isFetching} />
      ) : details.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the table">
          {details.error.message}
        </ConsoleAlert>
      ) : !d ? (
        <Skeleton className="h-48 w-full rounded-container" />
      ) : (
        <>
          <TableOverview details={d} />

          {!ready ? (
            <ConsoleAlert type="info" title={`The table is ${d.status.toLowerCase()}`}>
              Items can be explored once it is active. In the emulator this takes about 3 seconds.
            </ConsoleAlert>
          ) : (
            <>
              <ItemQueryForm details={d} explorer={explorer} />

              <ConsoleContainer
                title="Items returned"
                counter={results.data ? `(${formatCount(explorer.items.length)}${results.hasNextPage ? "+" : ""})` : undefined}
                description={
                  results.data ? (
                    <span className="num">
                      {explorer.submitted.mode === "scan" ? "Scan" : "Query"} {explorer.submitted.input.indexName ? `on index ${explorer.submitted.input.indexName}` : "on the table"} ·{" "}
                      {formatCount(explorer.scanned)} items read
                      {explorer.hiddenColumns > 0 ? ` · ${explorer.hiddenColumns} more attributes not shown as columns` : ""}
                    </span>
                  ) : undefined
                }
                actions={
                  <>
                    <ConsoleButton variant="icon" aria-label="Refresh" onClick={() => results.refetch()} disabled={results.isFetching} className="border-link text-link">
                      <RefreshCwIcon className={cn(results.isFetching && "animate-spin")} />
                    </ConsoleButton>
                    <ConsoleButton disabled={explorer.selectedItems.length !== 1} onClick={() => setEditing(explorer.selectedItems[0])}>
                      Edit item
                    </ConsoleButton>
                    <ConsoleButton disabled={explorer.selectedItems.length === 0} onClick={() => setDeleteKeys(explorer.selectedKeys)}>
                      Delete items
                    </ConsoleButton>
                    <ConsoleButton variant="primary" onClick={() => setEditing(null)}>
                      Create item
                    </ConsoleButton>
                  </>
                }
              >
                {results.isError ? (
                  <ConsoleAlert type="error" title="The request failed">
                    {results.error.message}
                  </ConsoleAlert>
                ) : results.isPending ? (
                  <div className="flex flex-col">
                    {Array.from({ length: 5 }, (_, i) => (
                      <div key={i} className="flex h-10 items-center gap-6 border-b border-rule">
                        <Skeleton className="size-4" />
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="h-4 w-56" />
                      </div>
                    ))}
                  </div>
                ) : explorer.items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <p className="font-bold">No items</p>
                    <p className="text-muted-foreground">
                      {explorer.submitted.mode === "query" ? "No items match this query." : "This table has no items yet."}
                    </p>
                    <ConsoleButton onClick={() => setEditing(null)}>Create item</ConsoleButton>
                  </div>
                ) : (
                  <>
                    <ItemsTable explorer={explorer} onOpen={setEditing} />
                    {results.hasNextPage ? (
                      <div className="flex justify-center pt-4">
                        <ConsoleButton onClick={() => results.fetchNextPage()} disabled={results.isFetchingNextPage}>
                          {results.isFetchingNextPage ? "Loading…" : "Load more"}
                        </ConsoleButton>
                      </div>
                    ) : null}
                  </>
                )}
              </ConsoleContainer>
            </>
          )}

          <ItemEditorDialog details={d} item={editing} onClose={() => setEditing(undefined)} />
          <DeleteItemsDialog table={table} keys={deleteKeys} onOpenChange={(open) => !open && setDeleteKeys(null)} onDeleted={explorer.clearSelection} />
        </>
      )}

      <DeleteTableDialog
        table={deleteTableOpen ? table : null}
        status={d?.status}
        onOpenChange={setDeleteTableOpen}
        onDeleted={() => router.push("/dynamodb")}
      />
    </PageContent>
  );
}
