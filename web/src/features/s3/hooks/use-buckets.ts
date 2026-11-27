import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchBuckets } from "../api/s3-api";
import { s3Keys } from "../query-keys";
import type { TListBucketsResponse } from "../types";

export function useBuckets() {
  return useQuery<TListBucketsResponse>({ queryKey: s3Keys.buckets(), queryFn: fetchBuckets });
}

/** One bucket's summary (object count, bytes) from the bucket list. */
export function useBucketSummary(bucket: string) {
  const query = useBuckets();
  const summary = useMemo(() => query.data?.buckets.find((b) => b.name === bucket), [query.data, bucket]);
  return { ...query, summary, limits: query.data?.limits };
}
