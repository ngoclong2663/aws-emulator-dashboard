import type { TStatus } from "@/components/console/StatusIndicator";

import type { TAlarm, TAlarmState, TDimension } from "../types";

export const alarmHref = (name: string) => `/cloudwatch/alarm?name=${encodeURIComponent(name)}`;
export const logGroupHref = (name: string) => `/cloudwatch/log-groups/view?name=${encodeURIComponent(name)}`;
export const metricsHref = (namespace?: string) => (namespace ? `/cloudwatch/metrics?namespace=${encodeURIComponent(namespace)}` : "/cloudwatch/metrics");

export const stateType = (s: TAlarmState): TStatus => (s === "ALARM" ? "error" : s === "OK" ? "success" : "stopped");
export const stateText = (s: TAlarmState) => (s === "ALARM" ? "In alarm" : s === "OK" ? "OK" : "Insufficient data");

export const SYMBOL: Record<string, string> = { GreaterThanThreshold: ">", GreaterThanOrEqualToThreshold: ">=", LessThanThreshold: "<", LessThanOrEqualToThreshold: "<=" };

export const MISSING_LABELS: Record<string, string> = { missing: "Missing", notBreaching: "Not breaching (good)", breaching: "Breaching (bad)", ignore: "Ignore (keep the state)" };

export const dimensionsText = (d: TDimension[]) => d.map((x) => `${x.name}=${x.value}`).join(", ");

/** "Sum of Orders > 10 for 2 of 3 periods of 60 s", or the composite rule. */
export function conditionText(a: TAlarm): string {
  if (a.kind === "composite") return a.rule ?? "";
  if (!a.metric) return "Metric math";
  const n = a.evaluationPeriods ?? 1;
  const d = a.datapointsToAlarm ?? n;
  return `${a.metric.stat} of ${a.metric.name} ${SYMBOL[a.comparison ?? ""] ?? a.comparison} ${a.threshold} for ${d} of ${n} period${n === 1 ? "" : "s"} of ${periodText(a.metric.period)}`;
}

export const periodText = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`);
export const rangeText = (m: number) => (m < 1440 ? `Last ${m / 60} h` : "Last day");
export function retentionText(days: number | null): string {
  if (days === null) return "Never expire";
  if (days < 365) return days === 1 ? "1 day" : `${days} days`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? "" : "s"} (${days} days)`;
}
