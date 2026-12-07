import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchStream, fetchStreams, updateStreamApi } from "../api/kinesis-api";
import { kinesisKeys } from "../query-keys";

export const useStreams = () => useQuery({ queryKey: kinesisKeys.streams(), queryFn: fetchStreams });

/** Resharding takes a few seconds: an updating stream is asked again until it settles. */
export const useStream = (name: string) =>
  useQuery({ queryKey: kinesisKeys.stream(name), queryFn: () => fetchStream(name), refetchInterval: (q) => (q.state.data && q.state.data.status !== "ACTIVE" ? 1_000 : false) });

export function useUpdateStream(name: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: updateStreamApi, onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: kinesisKeys.stream(name) }), client.invalidateQueries({ queryKey: kinesisKeys.streams() })]) });
}
