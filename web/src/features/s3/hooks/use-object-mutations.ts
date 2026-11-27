import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createFolderApi, deleteObjectsApi } from "../api/s3-api";
import { s3Keys } from "../query-keys";

function useInvalidateBucket() {
  const queryClient = useQueryClient();
  return (bucket: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: s3Keys.bucket(bucket) }),
      queryClient.invalidateQueries({ queryKey: s3Keys.buckets() }),
    ]);
}

export function useDeleteObjects(bucket: string) {
  const invalidate = useInvalidateBucket();
  return useMutation({
    mutationFn: ({ keys, prefixes }: { keys: string[]; prefixes: string[] }) => deleteObjectsApi(bucket, keys, prefixes),
    onSuccess: () => invalidate(bucket),
  });
}

export function useCreateFolder(bucket: string) {
  const invalidate = useInvalidateBucket();
  return useMutation({
    mutationFn: (key: string) => createFolderApi(bucket, key),
    onSuccess: () => invalidate(bucket),
  });
}

export { useInvalidateBucket };
