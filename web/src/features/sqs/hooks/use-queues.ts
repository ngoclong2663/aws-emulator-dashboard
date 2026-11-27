import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createQueueApi, deleteQueueApi, fetchQueue, fetchQueues, purgeQueueApi } from "../api/sqs-api";
import { sqsKeys } from "../query-keys";
import type { TCreateQueueBody } from "../schemas/sqs-schemas";

/** Counts are accurate and live in the emulator, so lists and details refresh every 5 s. */
export const useQueues = () => useQuery({ queryKey: sqsKeys.queues(), queryFn: fetchQueues, refetchInterval: 5_000 });
export const useQueue = (name: string) => useQuery({ queryKey: sqsKeys.queue(name), queryFn: () => fetchQueue(name), refetchInterval: 5_000 });

export function useQueuesScreen() {
  const query = useQueues();
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const queues = useMemo(() => query.data?.queues ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? queues.filter((q) => q.name.toLowerCase().includes(needle)) : queues;
  }, [queues, filter]);
  const selected = queues.find((q) => q.name === selectedName) ?? null;
  return { ...query, queues, visible, filter, setFilter, selected, setSelectedName };
}

function useInvalidateSqs() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: sqsKeys.all });
}

export function useCreateQueue() {
  const invalidate = useInvalidateSqs();
  return useMutation({ mutationFn: (body: TCreateQueueBody) => createQueueApi(body), onSuccess: invalidate });
}

export function useDeleteQueue() {
  const invalidate = useInvalidateSqs();
  return useMutation({ mutationFn: deleteQueueApi, onSuccess: invalidate });
}

/** One purge per queue every 60 s: remember when each queue was purged in this browser. */
export function usePurgeQueue() {
  const invalidate = useInvalidateSqs();
  const [purgedAt, setPurgedAt] = useState<Record<string, number>>({});
  const mutation = useMutation({
    mutationFn: purgeQueueApi,
    onSuccess: (_data, name) => {
      setPurgedAt((current) => ({ ...current, [name]: Date.now() }));
      return invalidate();
    },
  });
  const secondsLeft = (name: string, now: number) => {
    const at = purgedAt[name];
    if (!at) return 0;
    // Before the clock's first tick, `now` can be older than the purge.
    const elapsed = now > at ? now - at : 0;
    return Math.max(0, 60 - Math.floor(elapsed / 1000));
  };
  return { ...mutation, secondsLeft };
}
