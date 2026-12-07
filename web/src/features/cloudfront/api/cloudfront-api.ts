import { apiClient } from "@/lib/api-client";

import type { TDistributionUpdate, TFunctionTestBody, TInvalidationBody, TRequestBody } from "../schemas/cloudfront-schemas";
import type { TDistribution, TDistributionDetails, TFunctionTest, TInvalidation, TRequestResult } from "../types";

export const fetchDistributions = () => apiClient.get<{ distributions: TDistribution[] }>("/cloudfront/distributions");
export const fetchDistribution = (id: string) => apiClient.get<TDistributionDetails>("/cloudfront/distributions/detail", { id });
export const updateDistributionApi = (body: TDistributionUpdate) => apiClient.put<{ id: string; status: string }>("/cloudfront/distributions", body);
export const requestApi = (body: TRequestBody) => apiClient.post<TRequestResult>("/cloudfront/request", body);
export const invalidateApi = (body: TInvalidationBody) => apiClient.post<TInvalidation>("/cloudfront/invalidations", body);
export const testFunctionApi = (body: TFunctionTestBody) => apiClient.post<TFunctionTest>("/cloudfront/functions/test", body);
