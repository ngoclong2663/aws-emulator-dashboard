import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchTopic, fetchTopics, unsubscribeApi, updateSubscriptionApi } from "../api/sns-api";
import { snsKeys } from "../query-keys";

export const useTopics = () => useQuery({ queryKey: snsKeys.topics(), queryFn: fetchTopics });

/** Counts change a moment after each delivery, so a topic's page looks again. */
export const useTopic = (arn: string, pollMs: number | false = 5_000) => useQuery({ queryKey: snsKeys.topic(arn), queryFn: () => fetchTopic(arn), refetchInterval: pollMs });

export function useUpdateSubscription(topicArn: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: updateSubscriptionApi, onSuccess: () => client.invalidateQueries({ queryKey: snsKeys.topic(topicArn) }) });
}

export function useUnsubscribe(topicArn: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: unsubscribeApi, onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: snsKeys.topic(topicArn) }), client.invalidateQueries({ queryKey: snsKeys.topics() })]) });
}
