import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  deleteAlarmApi,
  deleteMetricFilterApi,
  fetchAlarm,
  fetchAlarms,
  fetchDashboards,
  fetchLogEvents,
  fetchLogGroup,
  fetchLogGroups,
  fetchMetricData,
  fetchMetrics,
  fetchNamespaces,
  insightsApi,
  putAlarmApi,
  putMetricApi,
  putMetricFilterApi,
  searchLogsApi,
  setAlarmStateApi,
  setRetentionApi,
} from "../api/cloudwatch-api";
import { cloudwatchKeys } from "../query-keys";
import type { TMetricDataBody } from "../schemas/cloudwatch-schemas";

/** The emulator evaluates alarms about every 30 seconds. */
const ALARM_POLL_MS = 15_000;

export const useNamespaces = () => useQuery({ queryKey: cloudwatchKeys.namespaces(), queryFn: fetchNamespaces });
export const useMetrics = (namespace: string) => useQuery({ queryKey: cloudwatchKeys.metrics(namespace), queryFn: () => fetchMetrics(namespace), enabled: Boolean(namespace) });
/** The graph keeps its last drawing while a new range or statistic loads. */
export const useMetricData = (body: TMetricDataBody | null) =>
  useQuery({ queryKey: cloudwatchKeys.data(body ?? ({} as TMetricDataBody)), queryFn: () => fetchMetricData(body as TMetricDataBody), enabled: Boolean(body), placeholderData: keepPreviousData, refetchInterval: 30_000 });
export const useAlarms = () => useQuery({ queryKey: cloudwatchKeys.alarms(), queryFn: fetchAlarms, refetchInterval: ALARM_POLL_MS });
export const useAlarm = (name: string) => useQuery({ queryKey: cloudwatchKeys.alarm(name), queryFn: () => fetchAlarm(name), enabled: Boolean(name), refetchInterval: ALARM_POLL_MS });
export const useDashboards = () => useQuery({ queryKey: cloudwatchKeys.dashboards(), queryFn: fetchDashboards });
/** `fresh`: read the list again on mount, for a picker in a dialog. */
export const useLogGroups = (fresh = false) => useQuery({ queryKey: cloudwatchKeys.groups(), queryFn: fetchLogGroups, refetchOnMount: fresh ? "always" : true });
export const useLogGroup = (name: string) => useQuery({ queryKey: cloudwatchKeys.group(name), queryFn: () => fetchLogGroup(name), enabled: Boolean(name) });
export const useLogEvents = (group: string, stream: string) => useQuery({ queryKey: cloudwatchKeys.events(group, stream), queryFn: () => fetchLogEvents(group, stream), enabled: Boolean(group && stream) });

export function usePutMetric() {
  const client = useQueryClient();
  return useMutation({ mutationFn: putMetricApi, onSuccess: () => client.invalidateQueries({ queryKey: cloudwatchKeys.all }) });
}

export function usePutAlarm() {
  const client = useQueryClient();
  return useMutation({ mutationFn: putAlarmApi, onSuccess: ({ name }) => Promise.all([client.invalidateQueries({ queryKey: cloudwatchKeys.alarms() }), client.invalidateQueries({ queryKey: cloudwatchKeys.alarm(name) })]) });
}

export function useDeleteAlarm() {
  const client = useQueryClient();
  return useMutation({ mutationFn: deleteAlarmApi, onSuccess: () => client.invalidateQueries({ queryKey: cloudwatchKeys.alarms() }) });
}

export function useSetAlarmState() {
  const client = useQueryClient();
  return useMutation({ mutationFn: setAlarmStateApi, onSuccess: (_, body) => Promise.all([client.invalidateQueries({ queryKey: cloudwatchKeys.alarms() }), client.invalidateQueries({ queryKey: cloudwatchKeys.alarm(body.name) })]) });
}

export const useSearchLogs = () => useMutation({ mutationFn: searchLogsApi });
export const useInsights = () => useMutation({ mutationFn: insightsApi });

export function usePutMetricFilter() {
  const client = useQueryClient();
  return useMutation({ mutationFn: putMetricFilterApi, onSuccess: (_, body) => Promise.all([client.invalidateQueries({ queryKey: cloudwatchKeys.group(body.group) }), client.invalidateQueries({ queryKey: cloudwatchKeys.groups() })]) });
}

export function useDeleteMetricFilter(group: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (name: string) => deleteMetricFilterApi(group, name), onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: cloudwatchKeys.group(group) }), client.invalidateQueries({ queryKey: cloudwatchKeys.groups() })]) });
}

export function useSetRetention() {
  const client = useQueryClient();
  return useMutation({ mutationFn: setRetentionApi, onSuccess: (_, body) => Promise.all([client.invalidateQueries({ queryKey: cloudwatchKeys.group(body.group) }), client.invalidateQueries({ queryKey: cloudwatchKeys.groups() })]) });
}
