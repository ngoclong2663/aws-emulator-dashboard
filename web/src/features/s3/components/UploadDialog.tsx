"use client";

import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { UploadIcon, XIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBytesText, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { useUploadQueue } from "../hooks/use-upload-queue";

type UploadDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bucket: string;
  prefix: string;
  queue: ReturnType<typeof useUploadQueue>;
  maxUploadBytes?: number;
};

const STATUS_TEXT = { queued: "Ready", uploading: "Uploading", done: "Uploaded", error: "Failed", rejected: "Skipped" } as const;

export function UploadDialog({ open, onOpenChange, bucket, prefix, queue, maxUploadBytes }: UploadDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    queue.addFiles(Array.from(event.dataTransfer.files));
  };

  const close = (next: boolean) => {
    if (queue.isRunning) return;
    if (!next) queue.reset();
    onOpenChange(next);
  };

  const finished = queue.items.length > 0 && queue.counts.queued === 0 && !queue.isRunning;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Upload</DialogTitle>
          <DialogDescription>
            To <span className="font-mono text-foreground">{bucket}/{prefix}</span>
          </DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed border-control px-4 py-6 text-center",
            dragging && "border-ring bg-raised",
          )}
        >
          <UploadIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          <p>Drop files here, or</p>
          <ConsoleButton onClick={() => inputRef.current?.click()} disabled={queue.isRunning}>
            Choose files
          </ConsoleButton>
          <p id="upload-limit" className="text-xs text-muted-foreground">
            Up to {maxUploadBytes ? formatBytesText(maxUploadBytes) : "64 MiB"} per file. Files over 16 MiB are sent in 8 MiB parts.
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            aria-describedby="upload-limit"
            onChange={(e) => {
              queue.addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>

        {queue.items.length > 0 ? (
          <ul className="flex max-h-64 flex-col overflow-y-auto">
            {queue.items.map((item) => (
              <li key={item.id} className="flex flex-col gap-1 border-b border-rule py-2 last:border-0">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{item.file.name}</span>
                  <span className="num shrink-0 text-xs text-muted-foreground">{formatBytesText(item.file.size)}</span>
                  <span
                    className={cn(
                      "w-20 shrink-0 text-right text-xs",
                      item.status === "done" && "text-positive",
                      (item.status === "error" || item.status === "rejected") && "text-negative",
                      (item.status === "queued" || item.status === "uploading") && "text-muted-foreground",
                    )}
                  >
                    {item.status === "uploading" ? `${Math.round(item.progress * 100)}%` : STATUS_TEXT[item.status]}
                  </span>
                  {item.status === "queued" || item.status === "rejected" ? (
                    <Button variant="ghost" size="icon-xs" aria-label={`Remove ${item.file.name}`} onClick={() => queue.remove(item.id)}>
                      <XIcon />
                    </Button>
                  ) : (
                    <span className="size-6 shrink-0" />
                  )}
                </div>
                {item.status === "uploading" ? (
                  <div className="h-1 w-full rounded-full bg-progress-track">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${item.progress * 100}%` }} />
                  </div>
                ) : null}
                {item.message ? <p className="text-xs text-negative">{item.message}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}

        <DialogFooter className="bg-transparent">
          {finished ? (
            <ConsoleButton variant="primary" onClick={() => close(false)}>Close</ConsoleButton>
          ) : (
            <>
              <ConsoleButton variant="link" onClick={() => close(false)} disabled={queue.isRunning}>Cancel</ConsoleButton>
              <ConsoleButton variant="primary" onClick={queue.start} disabled={queue.counts.queued === 0 || queue.isRunning}>
                {queue.isRunning ? "Uploading…" : `Upload ${pluralize(queue.counts.queued, "file")}`}
              </ConsoleButton>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
