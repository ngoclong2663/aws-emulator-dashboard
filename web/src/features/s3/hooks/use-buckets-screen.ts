import { useMemo, useState } from "react";

import { formatBytesText, pluralize } from "@/lib/format";

import { useBuckets } from "./use-buckets";

/** Buckets screen state: the name filter, totals, and the one finding to show under the title. */
export function useBucketsScreen() {
  const query = useBuckets();
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const buckets = useMemo(() => query.data?.buckets ?? [], [query.data]);
  const max = query.data?.limits.maxObjectsPerBucket ?? 1000;

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? buckets.filter((b) => b.name.includes(needle)) : buckets;
  }, [buckets, filter]);

  const totals = useMemo(
    () => ({
      objects: buckets.reduce((sum, b) => sum + b.objectCount, 0),
      bytes: buckets.reduce((sum, b) => sum + b.totalBytes, 0),
    }),
    [buckets],
  );

  const finding = useMemo(() => {
    if (buckets.length === 0) return null;
    const fullest = [...buckets].sort((a, b) => b.objectCount - a.objectCount)[0];
    if (fullest && fullest.objectCount >= max * 0.9) {
      return {
        tone: "negative" as const,
        text: `${fullest.name} holds ${fullest.objectCount} of ${max} objects. Writes fail at the limit.`,
      };
    }
    return {
      tone: "neutral" as const,
      text: `${pluralize(buckets.length, "bucket")} · ${pluralize(totals.objects, "object")} · ${formatBytesText(totals.bytes)} in memory`,
    };
  }, [buckets, max, totals]);

  // Drop a selection that no longer exists (deleted, or the emulator restarted).
  const selected = buckets.find((b) => b.name === selectedName) ?? null;

  return { ...query, buckets, visible, filter, setFilter, max, totals, finding, selected, setSelectedName };
}
