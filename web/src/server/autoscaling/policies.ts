import "server-only";

import { paginateDescribePolicies, type ScalingPolicy } from "@aws-sdk/client-auto-scaling";
import { ListMetricsCommand } from "@aws-sdk/client-cloudwatch";

import type { TGroup, TPolicy, TPolicyAlarm, TTargetTracking } from "@/features/autoscaling/types";
import { conditionText, dimensionsText, stateText, SYMBOL } from "@/features/cloudwatch/lib/cloudwatch";
import type { TAlarm, TAlarmState } from "@/features/cloudwatch/types";
import { allAlarms } from "@/server/cloudwatch/alarms";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";

const PREDEFINED_TEXT: Record<string, string> = {
  ASGAverageCPUUtilization: "the group's average CPU utilization",
  ASGAverageNetworkIn: "the group's average network in",
  ASGAverageNetworkOut: "the group's average network out",
  ALBRequestCountPerTarget: "requests per target",
};

function targetOf(p: ScalingPolicy): TTargetTracking | null {
  const c = p.TargetTrackingConfiguration;
  if (!c) return null;
  const custom = c.CustomizedMetricSpecification;
  const math = Boolean(custom?.Metrics?.length);
  return {
    value: c.TargetValue ?? 0,
    predefined: c.PredefinedMetricSpecification?.PredefinedMetricType ?? null,
    custom:
      custom && !math
        ? {
            namespace: custom.Namespace ?? "",
            name: custom.MetricName ?? "",
            stat: custom.Statistic ?? "Average",
            dimensions: (custom.Dimensions ?? []).map((d) => ({ name: d.Name ?? "", value: d.Value ?? "" })).sort((a, b) => order(a.name, b.name)),
          }
        : null,
    math,
    disableScaleIn: c.DisableScaleIn === true,
  };
}

/** What a target tracking policy keeps at its value. */
export function targetMetricText(t: TTargetTracking): string {
  if (t.predefined) return PREDEFINED_TEXT[t.predefined] ?? t.predefined;
  if (t.custom) return `the ${t.custom.stat.toLowerCase()} of ${t.custom.namespace} ${t.custom.name}`;
  return "a metric math expression";
}

/** Whether CloudWatch holds each alarm's metric with exactly its dimensions. */
async function dataOf(alarms: TAlarm[]): Promise<Map<string, boolean>> {
  const { cloudwatch } = await getClients();
  const out = new Map<string, boolean>();
  await Promise.all(
    alarms.map(async (a) => {
      if (!a.metric) return;
      const m = a.metric;
      const res = await cloudwatch.send(new ListMetricsCommand({ Namespace: m.namespace, MetricName: m.name, Dimensions: m.dimensions.map((d) => ({ Name: d.name, Value: d.value })) }));
      out.set(a.name, (res.Metrics ?? []).some((x) => (x.Dimensions ?? []).length === m.dimensions.length));
    }),
  );
  return out;
}

const ON: { key: "alarmActions" | "okActions" | "insufficientActions"; state: TAlarmState }[] = [
  { key: "alarmActions", state: "ALARM" },
  { key: "okActions", state: "OK" },
  { key: "insufficientActions", state: "INSUFFICIENT_DATA" },
];

function explainPolicy(p: Omit<TPolicy, "explain">, group: TGroup, alarms: TAlarm[]): string[] {
  const out: string[] = [];
  const t = p.target;
  if (t) {
    out.push(`Keeps ${targetMetricText(t)} at ${t.value}: CloudWatch alarms add instances above it${t.disableScaleIn ? "" : " and remove them below it"}.`);
    if (t.disableScaleIn) out.push("Scale in is disabled: the policy only adds instances.");
    if (!p.alarms.length)
      out.push(
        t.math
          ? "It has no alarm: the emulator makes none for target tracking on metric math, so the policy never scales here (AWS makes two). To scale on metric math here, use an alarm with metric math and a step policy."
          : "It has no alarm, so nothing runs it.",
      );
    else if (p.alarms.every((a) => a.hasData === false))
      out.push(
        t.predefined === "ASGAverageCPUUtilization"
          ? "Its alarms have no data: the emulator publishes CPUUtilization per instance, never for the group, so they stay Insufficient data and the policy never scales here. Try target tracking on a custom metric instead."
          : "Its alarms have no data: CloudWatch has no such metric for the group, so they stay Insufficient data and the policy doesn't act until something publishes it.",
      );
  } else if (p.type === "StepScaling" || p.type === "SimpleScaling") {
    if (!p.alarms.length) out.push("No alarm runs it: it changes the group only when you run it.");
    if (p.type === "StepScaling" && p.alarms.length)
      out.push("A step policy picks its step from how far the alarm's metric is past the threshold. An alarm state set by hand carries no value, so it doesn't change the group: to try the policy, run it with a metric value.");
    if (p.type === "SimpleScaling") out.push(`After it runs, it waits ${p.cooldown ?? group.defaultCooldown} s (its cooldown) before it can run again.`);
  }
  for (const a of p.alarms) {
    const alarm = alarms.find((x) => x.name === a.name);
    if (!a.actionsEnabled) out.push(`${a.name} has its actions disabled: it doesn't run the policy.`);
    else if (!t && a.hasData === false && alarm?.metric)
      out.push(`${a.name} has no data: CloudWatch has no ${alarm.metric.namespace} ${alarm.metric.name}${alarm.metric.dimensions.length ? ` for ${dimensionsText(alarm.metric.dimensions)}` : ""}, so it stays ${stateText(a.state)} until something publishes it.`);
    if (a.actionsEnabled && a.state === "ALARM" && a.on === "ALARM")
      out.push(`${a.name} is in alarm. AWS runs the policy again every minute while an alarm stays in alarm; the emulator runs it once per change of state, so the group takes no further step until the alarm goes back to OK and crosses again.`);
  }
  if (p.alarms.length && group.suspended.includes("AlarmNotification")) out.push("AlarmNotification is suspended for the group: no alarm runs this policy.");
  if (!p.enabled) out.push("The policy is disabled.");
  return out;
}

/** The group's policies, each with the alarms whose actions name it. */
export async function policiesOf(group: TGroup): Promise<TPolicy[]> {
  const { autoscaling: client } = await getClients();
  const raw: ScalingPolicy[] = [];
  for await (const page of paginateDescribePolicies({ client }, { AutoScalingGroupName: group.name })) raw.push(...(page.ScalingPolicies ?? []));
  if (!raw.length) return [];
  const alarms = await allAlarms();
  const linked = (p: ScalingPolicy) => {
    const arn = p.PolicyARN ?? "";
    const named = new Set((p.Alarms ?? []).map((a) => a.AlarmName ?? ""));
    return alarms.filter((a) => named.has(a.name) || ON.some(({ key }) => a[key].includes(arn)));
  };
  const used = [...new Map(raw.flatMap(linked).map((a) => [a.name, a])).values()];
  const data = await dataOf(used);
  return raw
    .map((p) => {
      const arn = p.PolicyARN ?? "";
      const policyAlarms: TPolicyAlarm[] = linked(p).map((a) => ({
        name: a.name,
        state: a.state,
        on: ON.find(({ key }) => a[key].includes(arn))?.state ?? "ALARM",
        condition: a.kind === "metric" && !a.metric ? `Metric math ${SYMBOL[a.comparison ?? ""] ?? a.comparison} ${a.threshold}` : conditionText(a),
        threshold: a.threshold,
        updatedAt: a.updatedAt,
        actionsEnabled: a.actionsEnabled,
        hasData: data.has(a.name) ? (data.get(a.name) ?? null) : null,
      }));
      const base: Omit<TPolicy, "explain"> = {
        name: p.PolicyName ?? "",
        arn,
        type: p.PolicyType ?? "SimpleScaling",
        adjustmentType: p.AdjustmentType ?? null,
        scalingAdjustment: p.ScalingAdjustment ?? null,
        minAdjustmentMagnitude: p.MinAdjustmentMagnitude ?? null,
        cooldown: p.Cooldown ?? null,
        warmup: p.EstimatedInstanceWarmup ?? null,
        steps: (p.StepAdjustments ?? []).map((s) => ({ lower: s.MetricIntervalLowerBound ?? null, upper: s.MetricIntervalUpperBound ?? null, adjustment: s.ScalingAdjustment ?? 0 })),
        target: targetOf(p),
        enabled: p.Enabled !== false,
        alarms: policyAlarms,
      };
      return { ...base, explain: explainPolicy(base, group, alarms) };
    })
    .sort((a, b) => order(a.name, b.name));
}
