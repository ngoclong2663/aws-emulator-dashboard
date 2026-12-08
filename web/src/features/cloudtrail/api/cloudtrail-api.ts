import { apiClient } from "@/lib/api-client";

import type { TBucketPolicyBody, TEventsQuery, TLoggingBody, TSelectorsBody, TTrailBody } from "../schemas/cloudtrail-schemas";
import type { TEvent, TEventPage, TPolicyResult, TTrail, TTrailSummary } from "../types";

export const fetchEvents = (q: TEventsQuery) => apiClient.get<TEventPage>("/cloudtrail/events", q);
export const fetchEvent = (id: string) => apiClient.get<TEvent>("/cloudtrail/events/detail", { id });
export const fetchTrails = () => apiClient.get<{ trails: TTrailSummary[] }>("/cloudtrail/trails");
export const fetchTrail = (name: string) => apiClient.get<TTrail>("/cloudtrail/trails/detail", { name });

export const putTrailApi = (body: TTrailBody) => apiClient.put<{ name: string; arn: string }>("/cloudtrail/trails", body);
export const deleteTrailApi = (name: string) => apiClient.delete<void>("/cloudtrail/trails", { query: { name } });
export const loggingApi = (body: TLoggingBody) => apiClient.post<void>("/cloudtrail/trails/logging", body);
export const selectorsApi = (body: TSelectorsBody) => apiClient.post<void>("/cloudtrail/trails/selectors", body);
export const bucketPolicyApi = (body: TBucketPolicyBody) => apiClient.post<TPolicyResult>("/cloudtrail/bucket-policy", body);
