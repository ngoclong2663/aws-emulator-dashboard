import type { TCostEstimate, TEstimateRequest } from "@/features/tags/types";
import { apiClient } from "@/lib/api-client";

export const estimateCost = (request: TEstimateRequest) => apiClient.post<TCostEstimate>("/cost/estimate", request);
