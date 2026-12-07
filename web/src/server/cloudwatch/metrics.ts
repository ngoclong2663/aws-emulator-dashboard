import "server-only";

import { type Dimension, GetMetricDataCommand, GetMetricStatisticsCommand, paginateListMetrics, PutMetricDataCommand, type StandardUnit } from "@aws-sdk/client-cloudwatch";

import type { TMetricDataBody, TPutMetricBody } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import type { TDimension, TMetric, TNamespace, TPoint } from "@/features/cloudwatch/types";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { collect } from "@/server/vpc/shared";

import { cloudwatch } from "./shared";

/** A namespace's metrics are listed up to this many; the emulator keeps at most 20,000 in all. */
const METRICS_MAX = 500;

const dimensionsOf = (d: Dimension[] | undefined): TDimension[] => (d ?? []).map((x) => ({ name: x.Name ?? "", value: x.Value ?? "" })).sort((a, b) => order(a.name, b.name));
export const toAws = (d: TDimension[]): Dimension[] => d.map((x) => ({ Name: x.name, Value: x.value }));
const keyOf = (m: TMetric) => `${m.namespace}\u0000${m.name}\u0000${m.dimensions.map((d) => `${d.name}=${d.value}`).join(",")}`;

/** Every namespace with its metric count, or one namespace's metrics. */
export function listMetrics(namespace?: string): Promise<{ namespaces: TNamespace[] } | { metrics: TMetric[]; truncated: boolean }> {
  return cloudwatch(async () => {
    const { cloudwatch: client } = await getClients();
    const items = await collect(paginateListMetrics({ client }, namespace ? { Namespace: namespace } : {}), (p) => p.Metrics);
    const metrics = [...new Map(items.map((m) => ({ namespace: m.Namespace ?? "", name: m.MetricName ?? "", dimensions: dimensionsOf(m.Dimensions) })).map((m) => [keyOf(m), m])).values()];
    if (!namespace) {
      const counts = new Map<string, number>();
      for (const m of metrics) counts.set(m.namespace, (counts.get(m.namespace) ?? 0) + 1);
      return { namespaces: [...counts].map(([name, n]) => ({ name, metrics: n })).sort((a, b) => order(a.name, b.name)) };
    }
    metrics.sort((a, b) => order(a.name, b.name) || order(keyOf(a), keyOf(b)));
    return { metrics: metrics.slice(0, METRICS_MAX), truncated: metrics.length > METRICS_MAX };
  });
}

/** One statistic of one metric, per period, oldest first. */
export async function pointsOf(m: { namespace: string; name: string; dimensions: TDimension[]; stat: string; period: number }, seconds: number): Promise<TPoint[]> {
  const { cloudwatch: client } = await getClients();
  const now = Date.now();
  const out = await client.send(
    new GetMetricDataCommand({
      StartTime: new Date(now - seconds * 1000),
      EndTime: new Date(now + 60_000),
      MetricDataQueries: [{ Id: "m", MetricStat: { Metric: { Namespace: m.namespace, MetricName: m.name, Dimensions: toAws(m.dimensions) }, Period: m.period, Stat: m.stat } }],
      ScanBy: "TimestampAscending",
    }),
  );
  const r = out.MetricDataResults?.[0];
  const points = (r?.Timestamps ?? []).map((t, i) => ({ t: t.toISOString(), v: r?.Values?.[i] ?? 0 }));
  return points.sort((a, b) => order(a.t, b.t));
}

export function metricData(body: TMetricDataBody): Promise<{ points: TPoint[] }> {
  return cloudwatch(async () => ({ points: await pointsOf(body, body.minutes * 60) }));
}

/**
 * The unit of the metric's latest datapoint in the last day. The emulator's GetMetricData returns one unit
 * when a metric holds several, so a test value in another unit would hide the metric's data.
 */
async function unitOf(body: TPutMetricBody): Promise<StandardUnit | undefined> {
  const { cloudwatch: client } = await getClients();
  const now = Date.now();
  const out = await client.send(
    new GetMetricStatisticsCommand({ Namespace: body.namespace, MetricName: body.name, Dimensions: toAws(body.dimensions), StartTime: new Date(now - 86_400_000), EndTime: new Date(now + 60_000), Period: 3600, Statistics: ["SampleCount"] }),
  );
  const latest = [...(out.Datapoints ?? [])].sort((a, b) => (b.Timestamp?.getTime() ?? 0) - (a.Timestamp?.getTime() ?? 0))[0];
  return latest?.Unit;
}

export function putMetric(body: TPutMetricBody): Promise<{ ok: true }> {
  return cloudwatch(async () => {
    const { cloudwatch: client } = await getClients();
    const unit = (body.unit as StandardUnit | undefined) ?? (await unitOf(body));
    await client.send(new PutMetricDataCommand({ Namespace: body.namespace, MetricData: [{ MetricName: body.name, Dimensions: toAws(body.dimensions), Value: body.value, Unit: unit, Timestamp: new Date() }] }));
    return { ok: true as const };
  });
}
