"use client";

import Link from "next/link";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime, formatCount } from "@/lib/format";

import { useRedrive } from "../hooks/use-redrive";

const TASK_STATUS = { RUNNING: "pending", COMPLETED: "success", FAILED: "error", CANCELLED: "stopped", CANCELLING: "pending" } as const;

/** Shown when other queues send their failed messages to this one. */
export function DeadLetterPanel({ queue, sourceQueues, available }: { queue: string; sourceQueues: string[]; available: number }) {
  const { status, start } = useRedrive(queue, true);
  const task = status.data?.task ?? null;
  const running = task?.status === "RUNNING";

  const onStart = async () => {
    try {
      await start.mutateAsync();
      toast.success("Redrive started");
      await status.refetch();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "The redrive could not start");
    }
  };

  return (
    <ConsoleContainer
      title="Dead-letter queue"
      description="Failed messages from the source queues land here. Fix the consumer, then move them back."
      actions={
        <ConsoleButton variant="primary" disabled={available === 0 || running || start.isPending} onClick={onStart}>
          {running ? "Redrive running…" : "Start DLQ redrive"}
        </ConsoleButton>
      }
    >
      <KeyValueGrid
        items={[
          {
            label: "Source queues",
            value: (
              <span className="flex flex-wrap gap-x-3">
                {sourceQueues.map((s) => (
                  <Link key={s} href={`/sqs/${encodeURIComponent(s)}`} className="font-bold text-link hover:text-link-hover hover:underline">
                    {s}
                  </Link>
                ))}
              </span>
            ),
          },
          { label: "Messages to move", value: <span className="num">{formatCount(available)}</span> },
          {
            label: "Last redrive",
            value: task ? (
              <span className="flex flex-col">
                <StatusIndicator type={TASK_STATUS[task.status as keyof typeof TASK_STATUS] ?? "info"}>
                  {task.status.charAt(0) + task.status.slice(1).toLowerCase()}
                </StatusIndicator>
                <span className="num text-xs text-counter">
                  {formatCount(task.moved)} moved{task.toMove !== null ? ` of ${formatCount(task.toMove)}` : ""} · {formatDateTime(task.startedAt) ?? "-"}
                </span>
                {task.failureReason ? <span className="text-xs text-negative">{task.failureReason}</span> : null}
              </span>
            ) : (
              "None yet"
            ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}
