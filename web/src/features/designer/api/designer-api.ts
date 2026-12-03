import type { TCostEstimate, TEstimateRequest, TTagDesign } from "@/features/tags/types";
import { apiClient } from "@/lib/api-client";

export const estimateCost = (request: TEstimateRequest) => apiClient.post<TCostEstimate>("/cost/estimate", request);
export const fetchTagDesign = (key: string, value: string) => apiClient.get<TTagDesign>("/tags/design", { key, value });
