"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytesText, formatCount, formatDateTime } from "@/lib/format";
import { useS3BrowserStore } from "@/store/s3-browser-store";

import { objectDownloadUrl } from "../api/s3-api";
import { useObjectDetails, useObjectPreview } from "../hooks/use-object-details";

function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="truncate font-mono text-[13px]" title={value}>
          {value}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Copy ${label}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="num min-w-0 truncate text-right">{children}</dd>
    </div>
  );
}

export function ObjectDetailsSheet({ bucket }: { bucket: string }) {
  const openKey = useS3BrowserStore((s) => s.openKey);
  const closeDetails = useS3BrowserStore((s) => s.closeDetails);
  const details = useObjectDetails(bucket, openKey);
  const preview = useObjectPreview(bucket, openKey);
  const d = details.data;
  const name = openKey?.split("/").pop() ?? "";

  return (
    <Sheet open={openKey !== null} onOpenChange={(open) => !open && closeDetails()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader className="border-b border-rule">
          <SheetTitle className="truncate font-mono text-base">{name}</SheetTitle>
          <SheetDescription className="truncate font-mono">{bucket}/{openKey}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-6 p-4">
          {openKey ? (
            <ConsoleButton render={<a href={objectDownloadUrl(bucket, openKey)} download />} className="w-fit">
              <DownloadIcon data-icon="inline-start" />
              Download
            </ConsoleButton>
          ) : null}

          <section className="flex flex-col gap-2">
            <h3 className="font-bold">Preview</h3>
            {preview.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : preview.isError ? (
              <p className="text-muted-foreground">The preview could not be loaded: {preview.error.message}</p>
            ) : preview.data?.kind === "image" && openKey ? (
              // eslint-disable-next-line @next/next/no-img-element -- streamed from the emulator, not a static asset
              <img src={objectDownloadUrl(bucket, openKey, true)} alt={name} className="max-h-80 w-fit max-w-full rounded-md bg-raised object-contain" />
            ) : preview.data?.kind === "text" || preview.data?.kind === "json" ? (
              <>
                <pre className="max-h-80 overflow-auto rounded-md bg-raised p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
                  {preview.data.text || "(empty file)"}
                </pre>
                {preview.data.truncated ? <p className="text-xs text-muted-foreground">Showing the first 1 MiB.</p> : null}
              </>
            ) : (
              <p className="text-muted-foreground">No preview for {preview.data?.contentType ?? "this type"}. Download it instead.</p>
            )}
          </section>

          <section className="flex flex-col gap-1">
            <h3 className="font-bold">Properties</h3>
            {details.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : details.isError ? (
              <p className="text-muted-foreground">{details.error.message}</p>
            ) : d ? (
              <dl>
                <Row label="Size">
                  {formatBytesText(d.size)} <span className="text-muted-foreground">({formatCount(d.size)} B)</span>
                </Row>
                <Row label="Content type">{d.contentType ?? "—"}</Row>
                <Row label="Last modified">{formatDateTime(d.lastModified) ?? "—"}</Row>
                <Row label="Storage class">{d.storageClass ?? "—"}</Row>
                <Row label="Encryption">{d.serverSideEncryption ?? "—"}</Row>
                <Row label="Version">{d.versionId ? <span className="font-mono">{d.versionId}</span> : "—"}</Row>
              </dl>
            ) : null}
          </section>

          {d ? (
            <section className="flex flex-col gap-1">
              <h3 className="font-bold">Identifiers</h3>
              <CopyValue label="Key" value={d.key} />
              <CopyValue label="S3 URI" value={`s3://${d.bucket}/${d.key}`} />
              <CopyValue label="ARN" value={`arn:aws:s3:::${d.bucket}/${d.key}`} />
              {d.etag ? <CopyValue label="ETag" value={d.etag} /> : null}
            </section>
          ) : null}

          {d ? (
            <section className="flex flex-col gap-1">
              <h3 className="font-bold">User metadata</h3>
              {Object.keys(d.metadata).length === 0 ? (
                <p className="text-muted-foreground">None</p>
              ) : (
                <dl>
                  {Object.entries(d.metadata).map(([k, v]) => (
                    <Row key={k} label={`x-amz-meta-${k}`}>
                      <span className="font-mono">{v}</span>
                    </Row>
                  ))}
                </dl>
              )}
            </section>
          ) : null}

          {d ? (
            <section className="flex flex-col gap-1">
              <h3 className="font-bold">Tags</h3>
              {d.tags.length === 0 ? (
                <p className="text-muted-foreground">None</p>
              ) : (
                <dl>
                  {d.tags.map((t) => (
                    <Row key={t.key} label={t.key}>
                      <span className="font-mono">{t.value}</span>
                    </Row>
                  ))}
                </dl>
              )}
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
