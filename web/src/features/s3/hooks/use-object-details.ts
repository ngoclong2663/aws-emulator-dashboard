import { useQuery } from "@tanstack/react-query";

import { fetchObjectDetails, fetchObjectPreview } from "../api/s3-api";
import { s3Keys } from "../query-keys";

export function useObjectDetails(bucket: string, key: string | null) {
  return useQuery({
    queryKey: s3Keys.objectDetails(bucket, key ?? ""),
    queryFn: () => fetchObjectDetails(bucket, key ?? ""),
    enabled: Boolean(key),
  });
}

export function useObjectPreview(bucket: string, key: string | null) {
  return useQuery({
    queryKey: s3Keys.objectPreview(bucket, key ?? ""),
    queryFn: () => fetchObjectPreview(bucket, key ?? ""),
    enabled: Boolean(key),
    staleTime: 30_000,
  });
}
