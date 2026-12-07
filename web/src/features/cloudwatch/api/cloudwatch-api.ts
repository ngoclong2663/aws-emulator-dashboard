import { apiClient } from "@/lib/api-client";

import type { TAlarmBody, TAlarmStateBody, TInsightsBody, TMetricDataBody, TMetricFilterBody, TPutMetricBody, TRetentionBody, TSearchBody } from "../schemas/cloudwatch-schemas";
import type { TAlarm, TAlarmDetails, TDashboard, TInsightsResult, TLogEvent, TLogGroup, TLogGroupDetails, TMetric, TNamespace, TPoint } from "../types";

export const fetchNamespaces = () => apiClient.get<{ namespaces: TNamespace[] }>("/cloudwatch/metrics");
export const fetchMetrics = (namespace: string) => apiClient.get<{ metrics: TMetric[]; truncated: boolean }>("/cloudwatch/metrics", { namespace });
export const fetchMetricData = (body: TMetricDataBody) => apiClient.post<{ points: TPoint[] }>("/cloudwatch/metrics/data", body);
export const putMetricApi = (body: TPutMetricBody) => apiClient.post<{ ok: true }>("/cloudwatch/metrics/put", body);
export const fetchAlarms = () => apiClient.get<{ alarms: TAlarm[] }>("/cloudwatch/alarms");
export const fetchAlarm = (name: string) => apiClient.get<TAlarmDetails>("/cloudwatch/alarms/detail", { name });
export const putAlarmApi = (body: TAlarmBody) => apiClient.put<{ name: string }>("/cloudwatch/alarms", body);
export const deleteAlarmApi = (name: string) => apiClient.delete<void>("/cloudwatch/alarms", { query: { name } });
export const setAlarmStateApi = (body: TAlarmStateBody) => apiClient.post<{ ok: true }>("/cloudwatch/alarms/state", body);
export const fetchDashboards = () => apiClient.get<{ dashboards: TDashboard[] }>("/cloudwatch/dashboards");
export const fetchLogGroups = () => apiClient.get<{ groups: TLogGroup[] }>("/logs/groups");
export const fetchLogGroup = (name: string) => apiClient.get<TLogGroupDetails>("/logs/groups/detail", { name });
export const fetchLogEvents = (group: string, stream: string) => apiClient.get<{ events: TLogEvent[] }>("/logs/events", { group, stream });
export const searchLogsApi = (body: TSearchBody) => apiClient.post<{ events: TLogEvent[]; matched: number; truncated: boolean }>("/logs/search", body);
export const insightsApi = (body: TInsightsBody) => apiClient.post<TInsightsResult>("/logs/insights", body);
export const putMetricFilterApi = (body: TMetricFilterBody) => apiClient.put<{ name: string }>("/logs/metric-filters", body);
export const deleteMetricFilterApi = (group: string, name: string) => apiClient.delete<void>("/logs/metric-filters", { query: { group, name } });
export const setRetentionApi = (body: TRetentionBody) => apiClient.put<{ retentionDays: number | null }>("/logs/retention", body);
