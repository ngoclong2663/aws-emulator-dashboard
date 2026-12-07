import "server-only";

import type { HostedZone, ResourceRecordSet } from "@aws-sdk/client-route-53";

import type { TAliasTarget, TPolicy, TRecord, TZone } from "@/features/route53/types";
import { ApiError } from "@/server/http/api-error";

export const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").trim();

/** Route 53 escapes "*" and other characters as \NNN (octal); names lose their trailing dot and are lowercase. */
export const plainName = (name: string | undefined) =>
  (name ?? "")
    .replace(/\\(\d{3})/gu, (_, code: string) => String.fromCharCode(Number.parseInt(code, 8)))
    .replace(/\.$/u, "")
    .toLowerCase();

export const plainZoneId = (id: string | undefined) => (id ?? "").replace(/^\/hostedzone\//u, "");

/** "[RRSet of type CNAME … is not permitted at apex …]" → the sentence inside. */
const changeMessage = (message: string) => message.replace(/^\[([\s\S]*)\]$/u, "$1").replace(/\]\s*,\s*\[/gu, "; ") || "Route 53 refused the change";

export async function route53<T>(notFound: "ZONE_NOT_FOUND" | "HEALTH_CHECK_NOT_FOUND", work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    if (code === "NoSuchHostedZone") throw new ApiError(404, "ZONE_NOT_FOUND", "The hosted zone does not exist");
    if (code === "NoSuchHealthCheck") throw new ApiError(404, "HEALTH_CHECK_NOT_FOUND", "The health check does not exist");
    if (code === "HealthCheckInUse") throw new ApiError(409, "HEALTH_CHECK_IN_USE", "A record uses this health check: remove it from the record first");
    if (code === "InvalidChangeBatch" || code === "InvalidInput" || code === "InvalidArgument") throw new ApiError(400, "INVALID_CHANGE", changeMessage(messageOf(err)));
    if (code === "NotFoundException" && notFound) throw new ApiError(404, notFound, notFound === "ZONE_NOT_FOUND" ? "The hosted zone does not exist" : "The health check does not exist");
    throw err;
  }
}

export function zoneOf(z: HostedZone): TZone {
  return { id: plainZoneId(z.Id), name: plainName(z.Name), private: z.Config?.PrivateZone ?? false, recordCount: z.ResourceRecordSetCount ?? 0, comment: z.Config?.Comment ?? "" };
}

function policyOf(r: ResourceRecordSet): TPolicy {
  if (r.Weight !== undefined) return "weighted";
  if (r.Failover) return "failover";
  if (r.Region) return "latency";
  if (r.GeoLocation) return "geolocation";
  if (r.GeoProximityLocation) return "geoproximity";
  if (r.MultiValueAnswer) return "multivalue";
  if (r.CidrRoutingConfig) return "ip";
  return "simple";
}

function locationOf(r: ResourceRecordSet): string | null {
  const g = r.GeoLocation;
  if (!g) return null;
  if (g.CountryCode === "*") return "*";
  if (g.CountryCode && g.SubdivisionCode) return `${g.CountryCode}-${g.SubdivisionCode}`;
  if (g.CountryCode) return g.CountryCode;
  if (g.ContinentCode) return `continent ${g.ContinentCode}`;
  return null;
}

/** A record as the console shows it; `targets` names what an alias points at. */
export function recordOf(r: ResourceRecordSet, targets: TAliasTarget[] = []): TRecord {
  const alias = r.AliasTarget ? { dnsName: plainName(r.AliasTarget.DNSName), zoneId: r.AliasTarget.HostedZoneId ?? "", evaluateHealth: r.AliasTarget.EvaluateTargetHealth ?? false } : null;
  return {
    name: plainName(r.Name),
    type: r.Type ?? "",
    ttl: r.TTL ?? null,
    values: (r.ResourceRecords ?? []).map((v) => v.Value ?? ""),
    alias,
    target: alias ? (targets.find((t) => t.dnsName === alias.dnsName && (t.kind !== "record" || t.zoneId === alias.zoneId)) ?? null) : null,
    setId: r.SetIdentifier ?? null,
    policy: policyOf(r),
    weight: r.Weight ?? null,
    region: r.Region ?? r.GeoProximityLocation?.AWSRegion ?? null,
    failover: r.Failover ?? null,
    location: locationOf(r),
    healthCheckId: r.HealthCheckId ?? null,
  };
}
