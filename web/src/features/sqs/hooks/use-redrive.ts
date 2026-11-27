import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchRedriveStatus, startRedriveApi } from "../api/sqs-api";
import { sqsKeys } from "../query-keys";

/** DLQ redrive (StartMessageMoveTask); polls the task every 2 s while it runs. */
export function useRedrive(queue: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: sqsKeys.redrive(queue),
    queryFn: () => fetchRedriveStatus(queue),
    enabled,
    refetchInterval: (query) => (query.state.data?.task?.status === "RUNNING" ? 2_000 : false),
  });
  const start = useMutation({
    mutationFn: () => startRedriveApi(queue),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sqsKeys.all }),
  });
  return { status, start };
}
