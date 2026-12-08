import { apiClient } from "@/lib/api-client";

import type { TEvaluateBody, TRuleBody, TSetupBody } from "../schemas/config-schemas";
import type { TConfigStatus, TResource, TResourceSummary, TRule, TRuleSummary, TTypeCount } from "../types";

export const fetchStatus = () => apiClient.get<TConfigStatus>("/config/status");
export const fetchRules = () => apiClient.get<{ rules: TRuleSummary[] }>("/config/rules");
export const fetchRule = (name: string) => apiClient.get<TRule>("/config/rules/detail", { name });
export const fetchResources = (type: string) => apiClient.get<{ resources: TResourceSummary[]; types: TTypeCount[] }>("/config/resources", { type });
export const fetchResource = (type: string, id: string) => apiClient.get<TResource>("/config/resources/detail", { type, id });

export const setupApi = (body: TSetupBody) => apiClient.put<void>("/config/setup", body);
export const recordingApi = (on: boolean) => apiClient.post<void>(`/config/recorder/${on ? "start" : "stop"}`, {});
export const putRuleApi = (body: TRuleBody) => apiClient.put<{ name: string }>("/config/rules", body);
export const deleteRuleApi = (name: string) => apiClient.delete<void>("/config/rules", { query: { name } });
export const evaluateApi = (body: TEvaluateBody) => apiClient.post<void>("/config/rules/evaluate", body);
