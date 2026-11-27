"use client";

import { useState } from "react";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectPanel } from "@/features/emulator/components/ConnectPanel";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { formatTime, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useTablesScreen } from "../hooks/use-tables";
import { CreateTableDialog } from "./CreateTableDialog";
import { DeleteTableDialog } from "./DeleteTableDialog";
import { TablesTable } from "./TablesTable";

const DYNAMODB_LIMITS: [string, string][] = [
  ["Item size", "400 KB"],
  ["Items per table", "No limit seen (memory bound)"],
  ["Batch write", "25 items per request"],
  ["ItemCount in DescribeTable", "Always 0: use a live count"],
  ["Data", "In memory, lost on stop"],
];

export function TablesScreen() {
  const screen = useTablesScreen();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const unavailable = screen.error instanceof ApiClientError && screen.error.status === 503;
  const selected = screen.selected;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon DynamoDB", href: "/dynamodb" }, { label: "Tables" }]} />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ConsoleContainer
          level={1}
          title="Tables"
          counter={screen.data ? `(${screen.tables.length})` : undefined}
          description="DynamoDB tables in the emulator's memory. Select a table to delete it, or open it to explore items."
          actions={
            <>
              <ConsoleButton variant="icon" aria-label="Refresh" onClick={() => screen.refetch()} disabled={screen.isFetching} className="border-link text-link">
                <RefreshCwIcon className={cn(screen.isFetching && "animate-spin")} />
              </ConsoleButton>
              <ConsoleButton disabled={!selected} onClick={() => setDeleteOpen(true)}>
                Delete
              </ConsoleButton>
              <CreateTableDialog />
            </>
          }
          footer={
            screen.dataUpdatedAt ? (
              <span className="num text-xs text-counter">Updated {formatTime(new Date(screen.dataUpdatedAt).toISOString())}</span>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-3">
            <TextFilter value={screen.filter} onChange={screen.setFilter} placeholder="Find tables by name" countText={pluralize(screen.visible.length, "match", "matches")} />
            {unavailable ? (
              <EmulatorUnavailable message={screen.error?.message ?? "No answer"} onRetry={() => screen.refetch()} isRetrying={screen.isFetching} />
            ) : screen.isError ? (
              <p className="py-6 text-center text-muted-foreground">
                Couldn&apos;t load tables: {screen.error.message}.{" "}
                <button type="button" className="font-bold text-link hover:underline" onClick={() => screen.refetch()}>
                  Retry
                </button>
              </p>
            ) : screen.isPending ? (
              <div className="flex flex-col">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="flex h-10 items-center gap-6 border-b border-rule">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="ml-auto h-4 w-28" />
                  </div>
                ))}
              </div>
            ) : screen.tables.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No tables</p>
                <p className="text-muted-foreground">You don&apos;t have any tables in this emulator.</p>
                <CreateTableDialog variant="normal" />
              </div>
            ) : screen.visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No matches</p>
                <p className="text-muted-foreground">No table name contains “{screen.filter}”.</p>
                <ConsoleButton onClick={() => screen.setFilter("")}>Clear filter</ConsoleButton>
              </div>
            ) : (
              <TablesTable tables={screen.visible} selectedName={selected?.name ?? null} onSelect={screen.setSelectedName} />
            )}
          </div>
        </ConsoleContainer>

        <ConnectPanel rows={DYNAMODB_LIMITS} />
      </div>

      <DeleteTableDialog
        table={deleteOpen ? (selected?.name ?? null) : null}
        status={selected?.status}
        onOpenChange={setDeleteOpen}
        onDeleted={() => screen.setSelectedName(null)}
      />
    </PageContent>
  );
}
