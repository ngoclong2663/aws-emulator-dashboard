import type { TMetricDataBody } from "./schemas/cloudwatch-schemas";

export const cloudwatchKeys = {
  all: ["cloudwatch"] as const,
  namespaces: () => [...cloudwatchKeys.all, "namespaces"] as const,
  metrics: (namespace: string) => [...cloudwatchKeys.all, "metrics", namespace] as const,
  data: (body: TMetricDataBody) => [...cloudwatchKeys.all, "data", body] as const,
  alarms: () => [...cloudwatchKeys.all, "alarms"] as const,
  alarm: (name: string) => [...cloudwatchKeys.all, "alarm", name] as const,
  dashboards: () => [...cloudwatchKeys.all, "dashboards"] as const,
  groups: () => [...cloudwatchKeys.all, "log-groups"] as const,
  group: (name: string) => [...cloudwatchKeys.all, "log-group", name] as const,
  events: (group: string, stream: string) => [...cloudwatchKeys.all, "events", group, stream] as const,
};
