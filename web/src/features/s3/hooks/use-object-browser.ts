import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useS3BrowserStore } from "@/store/s3-browser-store";

import { useBucketSummary } from "./use-buckets";
import { useObjects } from "./use-objects";
import { useUploadQueue } from "./use-upload-queue";

/** State of one bucket's browser: the folder (in the URL), filter, rows, selection and uploads. */
export function useObjectBrowser(bucket: string) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const prefix = searchParams.get("prefix") ?? "";

  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());

  const bucketInfo = useBucketSummary(bucket);
  const objects = useObjects(bucket, prefix, deferredSearch);
  const objectCount = bucketInfo.summary?.objectCount ?? 0;
  const uploads = useUploadQueue(bucket, prefix, bucketInfo.limits, objectCount);

  const selected = useS3BrowserStore((s) => s.selected);
  const toggle = useS3BrowserStore((s) => s.toggle);
  const setMany = useS3BrowserStore((s) => s.setMany);
  const clearSelection = useS3BrowserStore((s) => s.clearSelection);
  const openDetails = useS3BrowserStore((s) => s.openDetails);

  // A new folder or filter is a new listing: drop the old selection.
  useEffect(() => {
    clearSelection();
  }, [bucket, prefix, deferredSearch, clearSelection]);

  const goTo = useCallback(
    (nextPrefix: string) => {
      setSearch("");
      const params = new URLSearchParams(searchParams);
      if (nextPrefix) params.set("prefix", nextPrefix);
      else params.delete("prefix");
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const rowIds = useMemo(
    () => [
      ...objects.folders.map((f) => ({ id: f.prefix, kind: "folder" as const })),
      ...objects.objects.map((o) => ({ id: o.key, kind: "object" as const })),
    ],
    [objects.folders, objects.objects],
  );

  const selection = useMemo(() => {
    const entries = Object.entries(selected);
    return {
      keys: entries.filter(([, kind]) => kind === "object").map(([id]) => id),
      prefixes: entries.filter(([, kind]) => kind === "folder").map(([id]) => id),
      count: entries.length,
    };
  }, [selected]);

  const allSelected = rowIds.length > 0 && rowIds.every((r) => selected[r.id]);
  const someSelected = !allSelected && rowIds.some((r) => selected[r.id]);
  const toggleAll = () => setMany(rowIds, !allSelected);

  return {
    bucket,
    prefix,
    search,
    setSearch,
    isFiltering: deferredSearch.length > 0,
    goTo,
    bucketInfo,
    objects,
    uploads,
    selected,
    toggle,
    toggleAll,
    allSelected,
    someSelected,
    selection,
    clearSelection,
    openDetails,
  };
}

export type TObjectBrowser = ReturnType<typeof useObjectBrowser>;
