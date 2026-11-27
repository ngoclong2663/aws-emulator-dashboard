"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectPanel } from "@/features/emulator/components/ConnectPanel";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { useNow } from "@/hooks/use-now";
import { ApiClientError } from "@/lib/api-client";
import { formatTime, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useDeleteQueue, usePurgeQueue, useQueuesScreen } from "../hooks/use-queues";
import { CreateQueueDialog } from "./CreateQueueDialog";
import { PurgeQueueDialog } from "./PurgeQueueDialog";
import { QueuesTable } from "./QueuesTable";

const SQS_LIMITS: [string, string][] = [
  ["Message size", "1 MiB"],
  ["Batch", "10 messages per request"],
  ["Long polling", "Up to 20 s"],
  ["Purge", "Once per queue every 60 s"],
  ["Data", "In memory, lost on stop"],
];

export function QueuesScreen() {
  const screen = useQueuesScreen();
  const purge = usePurgeQueue();
  const del = useDeleteQueue();
  const now = useNow();
  const [purging, setPurging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const unavailable = screen.error instanceof ApiClientError && screen.error.status === 503;
  const selected = screen.selected;
  const wait = selected ? purge.secondsLeft(selected.name, now) : 0;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon SQS", href: "/sqs" }, { label: "Queues" }]} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ConsoleContainer
          level={1}
          title="Queues"
          counter={screen.data ? `(${screen.queues.length})` : undefined}
          description="Message counts refresh every 5 seconds."
          actions={
            <>
              <ConsoleButton variant="icon" aria-label="Refresh" onClick={() => screen.refetch()} disabled={screen.isFetching} className="border-link text-link">
                <RefreshCwIcon className={cn(screen.isFetching && "animate-spin")} />
              </ConsoleButton>
              <ConsoleButton disabled={!selected || wait > 0} onClick={() => setPurging(true)}>
                {wait > 0 ? `Purge (${wait}s)` : "Purge"}
              </ConsoleButton>
              <ConsoleButton disabled={!selected} onClick={() => setDeleting(true)}>
                Delete
              </ConsoleButton>
              <CreateQueueDialog />
            </>
          }
          footer={screen.dataUpdatedAt ? <span className="num text-xs text-counter">Updated {formatTime(new Date(screen.dataUpdatedAt).toISOString())}</span> : undefined}
        >
          <div className="flex flex-col gap-3">
            <TextFilter value={screen.filter} onChange={screen.setFilter} placeholder="Find queues by name" countText={pluralize(screen.visible.length, "match", "matches")} />
            {unavailable ? (
              <EmulatorUnavailable message={screen.error?.message ?? "No answer"} onRetry={() => screen.refetch()} isRetrying={screen.isFetching} />
            ) : screen.isError ? (
              <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load queues: {screen.error.message}</p>
            ) : screen.isPending ? (
              <Skeleton className="h-32 w-full" />
            ) : screen.queues.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No queues</p>
                <p className="text-muted-foreground">You don&apos;t have any queues in this emulator.</p>
                <CreateQueueDialog variant="normal" />
              </div>
            ) : screen.visible.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">No queue name contains “{screen.filter}”.</p>
            ) : (
              <QueuesTable queues={screen.visible} selectedName={selected?.name ?? null} onSelect={screen.setSelectedName} />
            )}
          </div>
        </ConsoleContainer>
        <ConnectPanel rows={SQS_LIMITS} />
      </div>

      <PurgeQueueDialog queue={purging ? (selected?.name ?? null) : null} onOpenChange={setPurging} purge={purge.mutateAsync} pending={purge.isPending} />
      <ConfirmDeleteDialog
        open={deleting && Boolean(selected)}
        title="Delete queue"
        description={<>Deletes {selected?.name} and all its messages. There is no undo.</>}
        confirmText={selected?.name ?? ""}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(selected?.name ?? "");
            toast.success(`Deleted queue ${selected?.name}`);
            setDeleting(false);
            screen.setSelectedName(null);
          } catch (err) {
            toast.error(err instanceof ApiClientError ? err.message : "The queue could not be deleted");
          }
        }}
      />
    </PageContent>
  );
}

