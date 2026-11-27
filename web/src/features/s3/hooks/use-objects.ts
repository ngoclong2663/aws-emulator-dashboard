import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { fetchObjects } from "../api/s3-api";
import { s3Keys } from "../query-keys";

const PAGE_SIZE = 200;

/** One folder level of a bucket, paged with ContinuationToken ("Load more"). */
export function useObjects(bucket: string, prefix: string, search: string) {
  const query = useInfiniteQuery({
    queryKey: s3Keys.objects(bucket, prefix, search),
    queryFn: ({ pageParam }) => fetchObjects({ bucket, prefix, search, token: pageParam, limit: PAGE_SIZE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken ?? undefined,
  });

  const rows = useMemo(() => {
    const pages = query.data?.pages ?? [];
    return {
      folders: pages.flatMap((p) => p.folders),
      objects: pages.flatMap((p) => p.objects),
    };
  }, [query.data]);

  return { ...query, ...rows };
}
