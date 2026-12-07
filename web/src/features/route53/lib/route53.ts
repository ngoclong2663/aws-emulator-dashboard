import type { TStatus } from "@/components/console/StatusIndicator";

import type { TRecordInput } from "../schemas/route53-schemas";
import type { THealthStatus, TPolicy, TRecord } from "../types";
import { CONTINENTS, VIEWERS, viewerOf } from "./viewers";

const enc = encodeURIComponent;

export const zoneHref = (id: string) => `/route53/zone?id=${enc(id)}`;
export const healthCheckHref = (id: string) => `/route53/health-checks/view?id=${enc(id)}`;

export const POLICY_LABELS: Record<TPolicy, string> = {
  simple: "Simple",
  weighted: "Weighted",
  failover: "Failover",
  latency: "Latency",
  geolocation: "Geolocation",
  geoproximity: "Geoproximity",
  multivalue: "Multivalue answer",
  ip: "IP-based",
};

/** What the emulator's own DNS does with each policy (measured on 1.0.635). */
export const EMULATOR_APPLIES: Record<TPolicy, boolean> = { simple: true, weighted: true, multivalue: true, failover: false, latency: false, geolocation: false, geoproximity: false, ip: false };

export function locationText(location: string): string {
  if (location === "*") return "Default (*)";
  if (location.startsWith("continent ")) return CONTINENTS[location.slice(10)] ?? location;
  return viewerOf(location)?.name ? `${viewerOf(location)?.name} (${location})` : location;
}

/** "Weighted 30", "Failover primary", "Latency eu-central-1", "Geolocation Germany (DE)". */
export function routingText(r: TRecord): string {
  const label = POLICY_LABELS[r.policy];
  if (r.policy === "weighted") return `${label} ${r.weight ?? 0}`;
  if (r.policy === "failover") return `${label} ${(r.failover ?? "").toLowerCase()}`;
  if (r.policy === "latency" || r.policy === "geoproximity") return r.region ? `${label} ${r.region}` : label;
  if (r.policy === "geolocation") return `${label} ${locationText(r.location ?? "*")}`;
  return label;
}

export const healthType = (s: THealthStatus): TStatus => (s === "healthy" ? "success" : s === "unhealthy" ? "error" : "pending");
export const healthText = (s: THealthStatus) => (s === "healthy" ? "Healthy" : s === "unhealthy" ? "Unhealthy" : "Unknown");

/** The zone's SOA and its own NS records belong to Route 53; geoproximity and IP-based records need Terraform or the CLI. */
export const isEditable = (r: TRecord, zoneName: string) => r.type !== "SOA" && !(r.type === "NS" && r.name === zoneName) && r.policy !== "geoproximity" && r.policy !== "ip";

/** The record as the API takes it back, so an edit or a delete names exactly this record. */
export function toInput(r: TRecord): TRecordInput {
  return {
    name: r.name,
    type: r.type as TRecordInput["type"],
    ttl: r.alias ? undefined : (r.ttl ?? 300),
    values: r.alias ? [] : r.values,
    alias: r.alias ?? undefined,
    policy: r.policy as TRecordInput["policy"],
    setId: r.setId ?? undefined,
    weight: r.policy === "weighted" ? (r.weight ?? 0) : undefined,
    region: r.policy === "latency" ? (r.region ?? undefined) : undefined,
    failover: r.failover ?? undefined,
    location: r.policy === "geolocation" ? (r.location ?? undefined) : undefined,
    healthCheckId: r.healthCheckId ?? undefined,
  };
}

/** Regions for a latency record: those nearest the viewers the test offers, and a few more. */
export const REGIONS = [...new Set([...VIEWERS.map((v) => v.region), "us-east-2", "us-west-2", "eu-west-3", "ap-northeast-2"])].sort();

export const LOCATIONS = [
  { value: "*", label: "Default (*): every other place" },
  ...Object.entries(CONTINENTS).map(([code, name]) => ({ value: `continent ${code}`, label: `Continent: ${name}` })),
  ...VIEWERS.map((v) => ({ value: v.country, label: `${v.name} (${v.country})` })),
];
