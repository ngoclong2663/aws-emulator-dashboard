"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectPanel } from "@/features/emulator/components/ConnectPanel";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { ApiClientError } from "@/lib/api-client";
import { formatTime, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useBucketsScreen } from "../hooks/use-buckets-screen";
import { BucketsTable } from "./BucketsTable";
import { CreateBucketDialog } from "./CreateBucketDialog";
import { DeleteBucketDialog } from "./DeleteBucketDialog";
import { EmptyBucketDialog } from "./EmptyBucketDialog";

export function BucketsScreen() {
  const screen = useBucketsScreen();
  const health = useEmulatorHealth();
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const unavailable = screen.error instanceof ApiClientError && screen.error.status === 503;
  const selected = screen.selected;

  const copyArn = async () => {
    if (!selected) return;
    await navigator.clipboard.writeText(`arn:aws:s3:::${selected.name}`);
    toast.success(`Copied the ARN of ${selected.name}`);
  };

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Amazon S3", href: "/s3" }, { label: "Buckets" }]} />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ConsoleContainer
          level={1}
          title="General purpose buckets"
          counter={screen.data ? `(${screen.buckets.length})` : undefined}
          description={
            screen.finding ? (
              <span className={cn(screen.finding.tone === "negative" && "text-negative")}>{screen.finding.text}</span>
            ) : (
              "Buckets are containers for data stored in S3. Here they live in the emulator's memory."
            )
          }
          actions={
            <>
              <ConsoleButton variant="icon" aria-label="Refresh" onClick={() => screen.refetch()} disabled={screen.isFetching} className="border-link text-link">
                <RefreshCwIcon className={cn(screen.isFetching && "animate-spin")} />
              </ConsoleButton>
              <ConsoleButton disabled={!selected} onClick={copyArn}>
                Copy ARN
              </ConsoleButton>
              <ConsoleButton disabled={!selected || selected.objectCount === 0} onClick={() => setEmptyOpen(true)}>
                Empty
              </ConsoleButton>
              <ConsoleButton disabled={!selected} onClick={() => setDeleteOpen(true)}>
                Delete
              </ConsoleButton>
              <CreateBucketDialog />
            </>
          }
          footer={
            screen.dataUpdatedAt ? (
              <span className="num text-xs text-counter">Updated {formatTime(new Date(screen.dataUpdatedAt).toISOString())}</span>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-3">
            <TextFilter
              value={screen.filter}
              onChange={screen.setFilter}
              placeholder="Find buckets by name"
              countText={pluralize(screen.visible.length, "match", "matches")}
            />

            {unavailable ? (
              <EmulatorUnavailable message={screen.error?.message ?? "No answer"} onRetry={() => screen.refetch()} isRetrying={screen.isFetching} />
            ) : screen.isError ? (
              <p className="py-6 text-center text-muted-foreground">
                Couldn&apos;t load buckets: {screen.error.message}.{" "}
                <button type="button" className="font-bold text-link hover:underline" onClick={() => screen.refetch()}>
                  Retry
                </button>
              </p>
            ) : screen.isPending ? (
              <div className="flex flex-col">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="flex h-10 items-center gap-6 border-b border-rule">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="ml-auto h-4 w-16" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                ))}
              </div>
            ) : screen.buckets.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No buckets</p>
                <p className="text-muted-foreground">You don&apos;t have any buckets in this emulator.</p>
                <CreateBucketDialog variant="normal" />
              </div>
            ) : screen.visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No matches</p>
                <p className="text-muted-foreground">No bucket name contains “{screen.filter}”.</p>
                <ConsoleButton onClick={() => screen.setFilter("")}>Clear filter</ConsoleButton>
              </div>
            ) : (
              <BucketsTable
                buckets={screen.visible}
                max={screen.max}
                region={health.data?.region ?? "us-east-1"}
                selectedName={selected?.name ?? null}
                onSelect={screen.setSelectedName}
              />
            )}
          </div>
        </ConsoleContainer>

        <ConnectPanel limits={screen.data?.limits} />
      </div>

      <EmptyBucketDialog bucket={emptyOpen ? (selected?.name ?? null) : null} objectCount={selected?.objectCount ?? 0} onOpenChange={setEmptyOpen} />
      <DeleteBucketDialog
        bucket={deleteOpen ? (selected?.name ?? null) : null}
        objectCount={selected?.objectCount ?? 0}
        onOpenChange={setDeleteOpen}
        onDeleted={() => screen.setSelectedName(null)}
      />
    </PageContent>
  );
}
