import { apiClient } from "@/lib/api-client";

import type { TPublishBody, TSubscriptionUpdate } from "../schemas/sns-schemas";
import type { TPublished, TTopic, TTopicDetails } from "../types";

export const fetchTopics = () => apiClient.get<{ topics: TTopic[] }>("/sns/topics");
export const fetchTopic = (arn: string) => apiClient.get<TTopicDetails>("/sns/topics/detail", { arn });
export const publishApi = (body: TPublishBody) => apiClient.post<TPublished>("/sns/publish", body);
export const updateSubscriptionApi = (body: TSubscriptionUpdate) => apiClient.put<{ arn: string }>("/sns/subscriptions", body);
export const unsubscribeApi = (arn: string) => apiClient.delete<void>("/sns/subscriptions", { query: { arn } });
