import { apiClient } from "@/lib/api-client";

import type { TTagDiagram, TTaggedResource, TTagSummary } from "../types";

export const fetchTags = () => apiClient.get<{ tags: TTagSummary[] }>("/tags");
/** No value: any value of the key. */
export const fetchTaggedResources = (key: string, value: string | null) =>
  apiClient.get<{ resources: TTaggedResource[] }>("/tags/resources", value === null ? { key } : { key, value });
export const fetchTagDiagram = (key: string, value: string | null) => apiClient.get<TTagDiagram>("/tags/diagram", value === null ? { key } : { key, value });
