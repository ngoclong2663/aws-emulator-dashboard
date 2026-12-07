import "server-only";

import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import {
  ChangeTagsForResourceCommand,
  CreateHealthCheckCommand,
  DeleteHealthCheckCommand,
  GetHealthCheckCommand,
  GetHealthCheckStatusCommand,
  type HealthCheck,
  type HealthCheckObservation,
  ListTagsForResourcesCommand,
  paginateListHealthChecks,
  paginateListHostedZones,
} from "@aws-sdk/client-route-53";

import type { THealthCheckCreate } from "@/features/route53/schemas/route53-schemas";
import type { THealthCheck, THealthCheckDetails, THealthCheckUser, THealthStatus, TObservation, TTag } from "@/features/route53/types";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { recordsOf } from "@/server/tags/diagram";
import { collect } from "@/server/vpc/shared";

import { recordOf, route53, zoneOf } from "./shared";

const HOUR_MS = 3_600_000;
/** AWS: a check is healthy while more than 18% of its checkers report success. */
const HEALTHY_SHARE = 0.18;

const isSuccess = (o: HealthCheckObservation) => (o.StatusReport?.Status ?? "").startsWith("Success");

async function observationsOf(id: string): Promise<HealthCheckObservation[]> {
  const { route53: client } = await getClients();
  try {
    return (await client.send(new GetHealthCheckStatusCommand({ HealthCheckId: id }))).HealthCheckObservations ?? [];
  } catch {
    return [];
  }
}

function targetOf(h: HealthCheck): string {
  const c = h.HealthCheckConfig;
  const type = c?.Type ?? "";
  if (type === "CALCULATED") return `${c?.HealthThreshold ?? 0} of ${c?.ChildHealthChecks?.length ?? 0} checks healthy`;
  if (type === "CLOUDWATCH_METRIC") return `alarm ${c?.AlarmIdentifier?.Name ?? ""}`.trim();
  if (type === "RECOVERY_CONTROL") return "routing control";
  const host = c?.FullyQualifiedDomainName ?? c?.IPAddress ?? "";
  const port = c?.Port ?? (type.startsWith("HTTPS") ? 443 : 80);
  return `${type.replace(/_STR_MATCH$/u, "")} ${host}:${port}${type === "TCP" ? "" : (c?.ResourcePath ?? "")}`;
}

/** Each check's status, as Route 53 decides it: disabled is healthy, inverted flips, calculated counts its children. */
function statusesOf(checks: HealthCheck[], observations: ReadonlyMap<string, HealthCheckObservation[]>): Map<string, THealthStatus> {
  const byId = new Map(checks.map((h) => [h.Id ?? "", h]));
  const done = new Map<string, THealthStatus>();
  const visit = (id: string, depth: number): THealthStatus => {
    const known = done.get(id);
    if (known) return known;
    const h = byId.get(id);
    if (!h || depth > 4) return "unknown";
    const c = h.HealthCheckConfig;
    let status: THealthStatus;
    if (c?.Disabled) status = "healthy";
    else {
      if (c?.Type === "CALCULATED") {
        const children = (c.ChildHealthChecks ?? []).map((child) => visit(child, depth + 1));
        const healthy = children.filter((s) => s === "healthy").length;
        status = healthy >= (c.HealthThreshold ?? 0) ? "healthy" : children.includes("unknown") ? "unknown" : "unhealthy";
      } else {
        const seen = observations.get(id) ?? [];
        status = seen.length === 0 ? "unknown" : seen.filter(isSuccess).length / seen.length > HEALTHY_SHARE ? "healthy" : "unhealthy";
      }
      if (c?.Inverted && status !== "unknown") status = status === "healthy" ? "unhealthy" : "healthy";
    }
    done.set(id, status);
    return status;
  };
  for (const id of byId.keys()) visit(id, 0);
  return done;
}

async function allChecks(): Promise<HealthCheck[]> {
  const { route53: client } = await getClients();
  return collect(paginateListHealthChecks({ client }, {}), (p) => p.HealthChecks);
}

async function namesOf(ids: string[]): Promise<Map<string, TTag[]>> {
  const { route53: client } = await getClients();
  const tags = new Map<string, TTag[]>();
  for (let i = 0; i < ids.length; i += 10) {
    const out = await client.send(new ListTagsForResourcesCommand({ ResourceType: "healthcheck", ResourceIds: ids.slice(i, i + 10) })).catch(() => null);
    for (const set of out?.ResourceTagSets ?? []) tags.set(set.ResourceId ?? "", (set.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })));
  }
  return tags;
}

function checkOf(h: HealthCheck, status: THealthStatus, seen: HealthCheckObservation[], tags: TTag[]): THealthCheck {
  const c = h.HealthCheckConfig;
  return {
    id: h.Id ?? "",
    name: tags.find((t) => t.key === "Name")?.value ?? "",
    type: c?.Type ?? "",
    target: targetOf(h),
    status,
    report: seen[0]?.StatusReport?.Status ?? null,
    checkers: seen.length,
    healthyCheckers: seen.filter(isSuccess).length,
    inverted: c?.Inverted ?? false,
    disabled: c?.Disabled ?? false,
  };
}

/** The statuses of these checks (and of a calculated check's children), for working out an answer. */
export async function healthOf(ids: string[]): Promise<Map<string, THealthStatus>> {
  if (ids.length === 0) return new Map();
  const checks = await allChecks();
  const observations = new Map(await Promise.all(checks.filter((h) => h.HealthCheckConfig?.Type !== "CALCULATED").map(async (h) => [h.Id ?? "", await observationsOf(h.Id ?? "")] as const)));
  return statusesOf(checks, observations);
}

export function listHealthChecks(): Promise<{ healthChecks: THealthCheck[] }> {
  return route53("HEALTH_CHECK_NOT_FOUND", async () => {
    const checks = await allChecks();
    const ids = checks.map((h) => h.Id ?? "");
    const [observations, tags] = await Promise.all([Promise.all(ids.map(async (id) => [id, await observationsOf(id)] as const)).then((all) => new Map(all)), namesOf(ids)]);
    const statuses = statusesOf(checks, observations);
    const healthChecks = checks.map((h) => checkOf(h, statuses.get(h.Id ?? "") ?? "unknown", observations.get(h.Id ?? "") ?? [], tags.get(h.Id ?? "") ?? []));
    return { healthChecks: healthChecks.sort((a, b) => order(a.name || a.id, b.name || b.id)) };
  });
}

/** The latest HealthCheckStatus of the last hour (1 healthy, 0 not); null when the emulator recorded none. */
async function metricOf(id: string): Promise<number | null> {
  const { cloudwatch } = await getClients();
  const now = Date.now();
  try {
    const out = await cloudwatch.send(
      new GetMetricDataCommand({
        StartTime: new Date(now - HOUR_MS),
        EndTime: new Date(now + 60_000),
        MetricDataQueries: [{ Id: "status", MetricStat: { Metric: { Namespace: "AWS/Route53", MetricName: "HealthCheckStatus", Dimensions: [{ Name: "HealthCheckId", Value: id }] }, Period: 60, Stat: "Minimum" } }],
        ScanBy: "TimestampDescending",
      }),
    );
    return out.MetricDataResults?.[0]?.Values?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Records in every zone that this check guards. */
async function usersOf(id: string): Promise<THealthCheckUser[]> {
  const { route53: client } = await getClients();
  const zones = await collect(paginateListHostedZones({ client }, {}), (p) => p.HostedZones);
  const users = await Promise.all(
    zones.map(async (z) => {
      const zone = zoneOf(z);
      const records = await recordsOf(client, zone.id).catch(() => []);
      return records.map((r) => recordOf(r)).filter((r) => r.healthCheckId === id).map((r) => ({ zoneId: zone.id, zoneName: zone.name, name: r.name, type: r.type, setId: r.setId }));
    }),
  );
  return users.flat();
}

export function getHealthCheck(id: string): Promise<THealthCheckDetails> {
  return route53("HEALTH_CHECK_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const { HealthCheck: h } = await client.send(new GetHealthCheckCommand({ HealthCheckId: id }));
    if (!h) throw new Error("GetHealthCheck returned no health check");
    const c = h.HealthCheckConfig;
    const calculated = c?.Type === "CALCULATED";
    const [statuses, seen, tags, metric, usedBy] = await Promise.all([healthOf([id]), calculated ? Promise.resolve([]) : observationsOf(id), namesOf([id]), metricOf(id), usersOf(id)]);
    const observations: TObservation[] = seen
      .map((o) => ({ region: o.Region ?? "", ip: o.IPAddress ?? "", status: o.StatusReport?.Status ?? "", checkedAt: o.StatusReport?.CheckedTime ? o.StatusReport.CheckedTime.toISOString() : null }))
      .sort((a, b) => order(a.region, b.region));
    const tagList = tags.get(id) ?? [];
    return {
      ...checkOf(h, statuses.get(id) ?? "unknown", seen, tagList),
      interval: c?.RequestInterval ?? null,
      failureThreshold: c?.FailureThreshold ?? null,
      children: c?.ChildHealthChecks ?? [],
      healthThreshold: c?.HealthThreshold ?? null,
      observations,
      metric,
      usedBy: usedBy.sort((a, b) => order(`${a.zoneName} ${a.name}`, `${b.zoneName} ${b.name}`)),
      tags: tagList.sort((a, b) => order(a.key, b.key)),
    };
  });
}

export function createHealthCheck(body: THealthCheckCreate): Promise<{ id: string }> {
  return route53("HEALTH_CHECK_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const calculated = body.type === "CALCULATED";
    const out = await client.send(
      new CreateHealthCheckCommand({
        CallerReference: crypto.randomUUID(),
        HealthCheckConfig: calculated
          ? { Type: "CALCULATED", ChildHealthChecks: body.children, HealthThreshold: body.healthThreshold ?? body.children.length, Inverted: body.inverted }
          : {
              Type: body.type,
              IPAddress: body.ip,
              FullyQualifiedDomainName: body.domain,
              Port: body.port ?? (body.type === "HTTPS" ? 443 : 80),
              ResourcePath: body.type === "TCP" ? undefined : (body.path ?? "/"),
              RequestInterval: body.interval,
              FailureThreshold: body.failureThreshold,
              Inverted: body.inverted,
            },
      }),
    );
    const id = out.HealthCheck?.Id ?? "";
    if (body.name) await client.send(new ChangeTagsForResourceCommand({ ResourceType: "healthcheck", ResourceId: id, AddTags: [{ Key: "Name", Value: body.name }] }));
    return { id };
  });
}

export function deleteHealthCheck(id: string): Promise<void> {
  return route53("HEALTH_CHECK_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    await client.send(new DeleteHealthCheckCommand({ HealthCheckId: id }));
  });
}
