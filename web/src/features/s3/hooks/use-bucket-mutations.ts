import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createBucketApi, deleteBucketApi, emptyBucketApi } from "../api/s3-api";
import { s3Keys } from "../query-keys";

export function useCreateBucket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createBucketApi(name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: s3Keys.buckets() }),
  });
}

export function useDeleteBucket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bucket, force }: { bucket: string; force: boolean }) => deleteBucketApi(bucket, force),
    onSuccess: (_data, { bucket }) => {
      queryClient.removeQueries({ queryKey: s3Keys.bucket(bucket) });
      return queryClient.invalidateQueries({ queryKey: s3Keys.buckets() });
    },
  });
}

export function useEmptyBucket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bucket: string) => emptyBucketApi(bucket),
    onSuccess: (_data, bucket) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: s3Keys.bucket(bucket) }),
        queryClient.invalidateQueries({ queryKey: s3Keys.buckets() }),
      ]),
  });
}
