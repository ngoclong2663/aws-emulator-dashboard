import { apiClient } from "@/lib/api-client";

import type { TEnvironment, TFunctionDetails, TFunctionSummary, TInvokeResult, TLogEvents, TSourceTrigger } from "../types";

export const fetchFunctions = () => apiClient.get<{ functions: TFunctionSummary[] }>("/lambda/functions");
export const fetchFunction = (name: string) => apiClient.get<TFunctionDetails>("/lambda/functions/detail", { name });
export const fetchEnvironment = (name: string) => apiClient.get<TEnvironment>("/lambda/functions/env", { name });
export const fetchLog = (name: string) => apiClient.get<TLogEvents>("/lambda/functions/log", { name });
export const fetchSourceTriggers = (arn: string) => apiClient.get<{ triggers: TSourceTrigger[] }>("/lambda/sources", { arn });

/** The settings, then `file`, or `s3Bucket` and `s3Key`. */
export const createFunctionApi = (form: FormData, onProgress?: (loaded: number, total: number) => void) =>
  apiClient.upload<TFunctionSummary>("/lambda/functions", form, onProgress);
export const updateCodeApi = (name: string, form: FormData, onProgress?: (loaded: number, total: number) => void) =>
  apiClient.upload<TFunctionSummary>("/lambda/functions/code", form, onProgress, { method: "PUT", query: { name } });
export const invokeApi = (name: string, event: unknown) => apiClient.post<TInvokeResult>(`/lambda/functions/invoke?name=${encodeURIComponent(name)}`, { event });
export const deleteFunctionApi = (name: string) => apiClient.delete<void>("/lambda/functions", { query: { name } });
