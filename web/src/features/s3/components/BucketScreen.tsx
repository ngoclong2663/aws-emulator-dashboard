"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs, type TCrumb } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { formatBytesText, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { objectDownloadUrl } from "../api/s3-api";
import { useObjectBrowser } from "../hooks/use-object-browser";
import { CapacityMeter } from "./CapacityMeter";
import { CreateFolderDialog } from "./CreateFolderDialog";
import { DeleteBucketDialog } from "./DeleteBucketDialog";
import { DeleteObjectsDialog, type TDeleteTarget } from "./DeleteObjectsDialog";
import { ObjectDetailsSheet } from "./ObjectDetailsSheet";
import { ObjectsTable } from "./ObjectsTable";
import { UploadDialog } from "./UploadDialog";

export function BucketScreen({ bucket }: { bucket: string }) {
  const router = useRouter();
  const browser = useObjectBrowser(bucket);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TDeleteTarget | null>(null);
  const [deleteBucketOpen, setDeleteBucketOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const { summary, limits } = browser.bucketInfo;
  const max = limits?.maxObjectsPerBucket ?? 1000;
  const { objects, selection } = browser;
  const error = objects.error;
  const notFound = error instanceof ApiClientError && error.code === "BUCKET_NOT_FOUND";
  const unavailable = error instanceof ApiClientError && error.status === 503;
  const isEmpty = !objects.isPending && objects.folders.length === 0 && objects.objects.length === 0;
  const singleObject = selection.count === 1 && selection.keys.length === 1 ? selection.keys[0] : null;
  const listed = objects.folders.length + objects.objects.length;

  const segments = browser.prefix.split("/").filter(Boolean);
  const crumbs: TCrumb[] = [
    { label: "Amazon S3", href: "/s3" },
    { label: "Buckets", href: "/s3" },
    { label: bucket, onClick: () => browser.goTo("") },
    ...segments.map((name, i) => ({ label: `${name}/`, onClick: () => browser.goTo(`${segments.slice(0, i + 1).join("/")}/`) })),
  ];

  const copyS3Uri = async () => {
    const uris = [...selection.prefixes, ...selection.keys].map((k) => `s3://${bucket}/${k}`);
    await navigator.clipboard.writeText(uris.join("\n"));
    toast.success(uris.length === 1 ? "Copied the S3 URI" : `Copied ${uris.length} S3 URIs`);
  };

  return (
    <PageContent>
      <div
        className="flex flex-col gap-5"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length && !notFound) {
            browser.uploads.addFiles(Array.from(e.dataTransfer.files));
            setUploadOpen(true);
          }
        }}
      >
        <ConsoleBreadcrumbs items={crumbs} />

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-2xl leading-8 font-bold">{bucket}</h1>
            {summary ? (
              <p className="num text-muted-foreground">
                {formatBytesText(summary.totalBytes)} · created {formatDateTime(summary.createdAt) ?? "-"}
              </p>
            ) : null}
          </div>
          <ConsoleButton onClick={() => setDeleteBucketOpen(true)} disabled={notFound}>
            Delete bucket
          </ConsoleButton>
        </div>

        {summary && summary.objectCount >= max * 0.9 ? (
          <ConsoleAlert type="warning" title="This bucket is close to the emulator's object limit">
            AWS Emulator keeps at most {max.toLocaleString("en-US")} objects per bucket. Writes past the limit fail with a ValidationException.
          </ConsoleAlert>
        ) : null}

        <ConsoleContainer
          title="Objects"
          counter={objects.data ? `(${listed}${objects.hasNextPage ? "+" : ""})` : undefined}
          description={
            summary ? <CapacityMeter count={summary.objectCount} max={max} size="full" className="mt-1.5" /> : browser.bucketInfo.isPending ? <Skeleton className="mt-1.5 h-5 w-72" /> : null
          }
          actions={
            <>
              <ConsoleButton variant="icon" aria-label="Refresh" onClick={() => objects.refetch()} disabled={objects.isFetching} className="border-link text-link">
                <RefreshCwIcon className={cn(objects.isFetching && "animate-spin")} />
              </ConsoleButton>
              <ConsoleButton disabled={selection.count === 0} onClick={copyS3Uri}>
                Copy S3 URI
              </ConsoleButton>
              <ConsoleButton
                disabled={!singleObject}
                render={singleObject ? <a href={objectDownloadUrl(bucket, singleObject)} download /> : undefined}
              >
                Download
              </ConsoleButton>
              <ConsoleButton disabled={selection.count === 0} onClick={() => setDeleteTarget({ keys: selection.keys, prefixes: selection.prefixes })}>
                Delete
              </ConsoleButton>
              <ConsoleButton onClick={() => setFolderOpen(true)} disabled={notFound}>
                Create folder
              </ConsoleButton>
              <ConsoleButton variant="primary" onClick={() => setUploadOpen(true)} disabled={notFound}>
                Upload
              </ConsoleButton>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <TextFilter value={browser.search} onChange={browser.setSearch} placeholder="Find objects by prefix" countText={`${listed} found`} />

            <div className={cn("rounded-lg", dragging && "outline-2 outline-offset-4 outline-ring outline-dashed")}>
              {notFound ? (
                <ConsoleAlert
                  type="error"
                  title={`Bucket ${bucket} doesn't exist`}
                  action={<ConsoleButton onClick={() => router.push("/s3")}>Go to buckets</ConsoleButton>}
                >
                  It may have been deleted, or the emulator restarted and lost its data.
                </ConsoleAlert>
              ) : unavailable ? (
                <EmulatorUnavailable message={error.message} onRetry={() => objects.refetch()} isRetrying={objects.isFetching} />
              ) : objects.isError ? (
                <p className="py-6 text-center text-muted-foreground">
                  Couldn&apos;t list objects: {objects.error.message}.{" "}
                  <button type="button" className="font-bold text-link hover:underline" onClick={() => objects.refetch()}>
                    Retry
                  </button>
                </p>
              ) : objects.isPending ? (
                <div className="flex flex-col">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="flex h-10 items-center gap-6 border-b border-rule">
                      <Skeleton className="size-4" />
                      <Skeleton className="h-4 w-56" />
                      <Skeleton className="ml-auto h-4 w-28" />
                    </div>
                  ))}
                </div>
              ) : isEmpty ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <p className="font-bold">{browser.isFiltering ? "No matches" : "No objects"}</p>
                  <p className="text-muted-foreground">
                    {browser.isFiltering
                      ? `Nothing here starts with “${browser.search.trim()}”.`
                      : `You don't have any objects in this ${browser.prefix ? "folder" : "bucket"}. Drop files here or upload them.`}
                  </p>
                  {!browser.isFiltering ? <ConsoleButton onClick={() => setUploadOpen(true)}>Upload</ConsoleButton> : null}
                </div>
              ) : (
                <>
                  <ObjectsTable
                    folders={objects.folders}
                    objects={objects.objects}
                    selected={browser.selected}
                    allSelected={browser.allSelected}
                    someSelected={browser.someSelected}
                    onToggle={browser.toggle}
                    onToggleAll={browser.toggleAll}
                    onOpenFolder={browser.goTo}
                    onOpenObject={browser.openDetails}
                  />
                  {objects.hasNextPage ? (
                    <div className="flex justify-center pt-4">
                      <ConsoleButton onClick={() => objects.fetchNextPage()} disabled={objects.isFetchingNextPage}>
                        {objects.isFetchingNextPage ? "Loading…" : "Load more"}
                      </ConsoleButton>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </ConsoleContainer>
      </div>

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} bucket={bucket} prefix={browser.prefix} queue={browser.uploads} maxUploadBytes={limits?.maxUploadBytes} />
      <CreateFolderDialog open={folderOpen} onOpenChange={setFolderOpen} bucket={bucket} prefix={browser.prefix} />
      <DeleteObjectsDialog bucket={bucket} target={deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)} onDeleted={browser.clearSelection} />
      <DeleteBucketDialog
        bucket={deleteBucketOpen ? bucket : null}
        objectCount={summary?.objectCount ?? 0}
        onOpenChange={setDeleteBucketOpen}
        onDeleted={() => router.push("/s3")}
      />
      <ObjectDetailsSheet bucket={bucket} />
    </PageContent>
  );
}
