"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { useNow } from "@/hooks/use-now";
import { ApiClientError } from "@/lib/api-client";
import { formatDuration } from "@/lib/duration";
import { formatBytesText, formatCount, formatDateTime } from "@/lib/format";
import { QueueTriggersPanel } from "@/features/lambda/components/QueueTriggersPanel";

import { useDeleteQueue, usePurgeQueue, useQueue } from "../hooks/use-queues";
import { DeadLetterPanel } from "./DeadLetterPanel";
import { PurgeQueueDialog } from "./PurgeQueueDialog";
import { ReceiveMessagesPanel } from "./ReceiveMessagesPanel";
import { SendMessagePanel } from "./SendMessagePanel";

export function QueueScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useQueue(name);
  const purge = usePurgeQueue();
  const del = useDeleteQueue();
  const now = useNow();
  const [purging, setPurging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const q = query.data;
  const err = query.error;
  const wait = purge.secondsLeft(name, now);

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon SQS", href: "/sqs" }, { label: "Queues", href: "/sqs" }, { label: name }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 truncate text-2xl leading-8 font-bold">{name}</h1>
        <div className="flex gap-2">
          <ConsoleButton disabled={!q || wait > 0} onClick={() => setPurging(true)}>
            {wait > 0 ? `Purge (${wait}s)` : "Purge"}
          </ConsoleButton>
          <ConsoleButton disabled={!q} onClick={() => setDeleting(true)}>
            Delete
          </ConsoleButton>
        </div>
      </div>

      {err instanceof ApiClientError && err.code === "QUEUE_NOT_FOUND" ? (
        <ConsoleAlert type="error" title={`Queue ${name} doesn't exist`} action={<ConsoleButton onClick={() => router.push("/sqs")}>Go to queues</ConsoleButton>}>
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the queue">
          {err?.message}
        </ConsoleAlert>
      ) : !q ? (
        <Skeleton className="h-48 w-full rounded-container" />
      ) : (
        <>
          <ConsoleContainer title="Details" description="Counts refresh every 5 seconds.">
            <KeyValueGrid
              items={[
                { label: "Type", value: q.type === "fifo" ? "FIFO" : "Standard" },
                { label: "Messages available", value: <span className="num">{formatCount(q.available)}</span> },
                { label: "Messages in flight", value: <span className="num">{formatCount(q.inFlight)}</span> },
                { label: "Messages delayed", value: <span className="num">{formatCount(q.delayed)}</span> },
                { label: "Visibility timeout", value: formatDuration(q.visibilityTimeout) },
                { label: "Retention period", value: formatDuration(q.retentionSeconds) },
                { label: "Delivery delay", value: formatDuration(q.delaySeconds) },
                { label: "Maximum message size", value: formatBytesText(q.maxMessageBytes) },
                { label: "Receive wait time", value: formatDuration(q.receiveWaitSeconds) },
                ...(q.type === "fifo" ? [{ label: "Content-based deduplication", value: q.contentBasedDeduplication ? "On" : "Off" }] : []),
                {
                  label: "Dead-letter queue",
                  value: q.deadLetterQueue ? (
                    <span>
                      <Link href={`/sqs/${encodeURIComponent(q.deadLetterQueue)}`} className="font-bold text-link hover:text-link-hover hover:underline">
                        {q.deadLetterQueue}
                      </Link>{" "}
                      <span className="text-counter">after {q.maxReceiveCount} receives</span>
                    </span>
                  ) : (
                    "-"
                  ),
                },
                { label: "Created", value: formatDateTime(q.createdAt) ?? "-" },
                { label: "URL", value: <CopyText value={q.url} label="queue URL" /> },
                { label: "ARN", value: <CopyText value={q.arn} label="queue ARN" /> },
                { label: "Tags", value: Object.keys(q.tags).length ? Object.entries(q.tags).map(([k, v]) => `${k}=${v}`).join(", ") : "-" },
              ]}
            />
          </ConsoleContainer>

          {q.sourceQueues.length > 0 ? <DeadLetterPanel queue={name} sourceQueues={q.sourceQueues} available={q.available} /> : null}

          <QueueTriggersPanel arn={q.arn} />

          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <SendMessagePanel queue={name} fifo={q.type === "fifo"} />
            <ReceiveMessagesPanel queue={name} visibilityTimeout={q.visibilityTimeout} maxReceiveCount={q.maxReceiveCount} />
          </div>
        </>
      )}

      <PurgeQueueDialog queue={purging ? name : null} onOpenChange={setPurging} purge={purge.mutateAsync} pending={purge.isPending} />
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete queue"
        description={<>Deletes {name} and all its messages. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(name);
            toast.success(`Deleted queue ${name}`);
            router.push("/sqs");
          } catch (e) {
            toast.error(e instanceof ApiClientError ? e.message : "The queue could not be deleted");
          }
        }}
      />
    </PageContent>
  );
}
