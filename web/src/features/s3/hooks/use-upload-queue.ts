import { useCallback, useState } from "react";

import { ApiClientError } from "@/lib/api-client";

import { uploadObjectsApi } from "../api/s3-api";
import type { TS3Limits } from "../types";
import { useInvalidateBucket } from "./use-object-mutations";

export type TUploadItem = {
  id: string;
  file: File;
  status: "queued" | "uploading" | "done" | "error" | "rejected";
  progress: number; // 0..1
  message?: string;
};

/**
 * Uploads files one at a time so each gets its own progress and result.
 * Files over the size limit, or past the bucket's object limit, are rejected before sending.
 */
export function useUploadQueue(bucket: string, prefix: string, limits: TS3Limits | undefined, objectCount: number) {
  const [items, setItems] = useState<TUploadItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const invalidate = useInvalidateBucket();

  const update = useCallback((id: string, patch: Partial<TUploadItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      setItems((current) => {
        const pending = current.filter((i) => i.status === "queued").length;
        let room = (limits?.maxObjectsPerBucket ?? Number.POSITIVE_INFINITY) - objectCount - pending;
        const added = files.map<TUploadItem>((file) => {
          const id = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
          if (limits && file.size > limits.maxUploadBytes) {
            return { id, file, status: "rejected", progress: 0, message: `Over the ${limits.maxUploadBytes / 1024 / 1024} MiB limit` };
          }
          if (room <= 0) {
            return { id, file, status: "rejected", progress: 0, message: "The bucket would pass 1,000 objects" };
          }
          room -= 1;
          return { id, file, status: "queued", progress: 0 };
        });
        return [...current, ...added];
      });
    },
    [limits, objectCount],
  );

  const remove = useCallback((id: string) => setItems((current) => current.filter((i) => i.id !== id)), []);
  const reset = useCallback(() => setItems([]), []);

  const start = useCallback(async () => {
    setIsRunning(true);
    const queue = items.filter((i) => i.status === "queued");
    for (const item of queue) {
      update(item.id, { status: "uploading", progress: 0 });
      try {
        await uploadObjectsApi(bucket, prefix, [item.file], (loaded, total) => update(item.id, { progress: loaded / total }));
        update(item.id, { status: "done", progress: 1 });
      } catch (err) {
        update(item.id, {
          status: "error",
          message: err instanceof ApiClientError ? err.message : "Upload failed",
        });
      }
    }
    setIsRunning(false);
    await invalidate(bucket);
  }, [bucket, invalidate, items, prefix, update]);

  const counts = {
    queued: items.filter((i) => i.status === "queued").length,
    done: items.filter((i) => i.status === "done").length,
    failed: items.filter((i) => i.status === "error" || i.status === "rejected").length,
  };

  return { items, addFiles, remove, reset, start, isRunning, counts };
}
