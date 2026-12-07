import type { TAnswerRecord, THealthStatus, TRecord, TTestResult } from "@/features/route53/types";
import { continentOfRegion, viewerOf } from "@/features/route53/lib/viewers";

type TAws = TTestResult["aws"];
type TViewer = { country?: string; region?: string };

const norm = (name: string) => name.toLowerCase().replace(/\.$/u, "");
const pct = (share: number) => `${Math.round(share * 100)}%`;
const label = (r: TRecord) => r.setId ?? r.name;
const MAX_DEPTH = 3;

/** true healthy, false unhealthy, null no health check (Route 53 then treats the record as healthy). */
function healthOf(r: TRecord, records: TRecord[], health: ReadonlyMap<string, THealthStatus>, depth: number): boolean | null {
  if (r.healthCheckId) {
    const s = health.get(r.healthCheckId) ?? "unknown";
    return s === "healthy" ? true : s === "unhealthy" ? false : null;
  }
  if (r.alias?.evaluateHealth && r.target?.kind === "record" && depth < MAX_DEPTH) {
    const targets = records.filter((t) => t.name === norm(r.alias?.dnsName ?? "") && t.type === r.type);
    const states = targets.map((t) => healthOf(t, records, health, depth + 1));
    if (states.length === 0) return null;
    return states.some((s) => s !== false) ? (states.some((s) => s === true) ? true : null) : false;
  }
  return null;
}

/** An alias inside the zone answers with its target's values; outside it, with the target's addresses, named here. */
function valuesOf(r: TRecord, records: TRecord[], health: ReadonlyMap<string, THealthStatus>, viewer: TViewer, depth: number): string[] {
  if (!r.alias) return r.values;
  if (r.target?.kind === "record" && depth < MAX_DEPTH) return answer(records, { name: r.alias.dnsName, type: r.type }, health, viewer, depth + 1).values;
  return [norm(r.alias.dnsName)];
}

const up = (h: boolean | null) => h !== false;

/** Healthy ones, or all of them when none is: Route 53 then answers as if every record were healthy. */
function poolOf(group: TRecord[], states: Map<TRecord, boolean | null>): { pool: TRecord[]; allDown: boolean } {
  const healthy = group.filter((r) => up(states.get(r) ?? null));
  return healthy.length ? { pool: healthy, allDown: false } : { pool: group, allDown: true };
}

/**
 * What Route 53 on AWS would answer, from its documented rules. The emulator applies simple and weighted records only
 * (measured), so this is worked out here: failover, latency, geolocation and multivalue follow the health checks and the
 * viewer's location.
 */
export function answer(records: TRecord[], q: { name: string; type: string }, health: ReadonlyMap<string, THealthStatus>, viewer: TViewer, depth = 0): TAws {
  const name = norm(q.name);
  let atName = records.filter((r) => r.name === name);
  let wildcard = false;
  if (atName.length === 0 && name.includes(".")) {
    atName = records.filter((r) => r.name === `*.${name.split(".").slice(1).join(".")}`);
    wildcard = atName.length > 0;
  }
  if (atName.length === 0) return { code: "NXDOMAIN", values: [], policy: "none", reason: "No record has this name, so the name doesn't exist (NXDOMAIN).", records: [] };
  let group = atName.filter((r) => r.type === q.type);
  if (group.length === 0) {
    const cname = atName.filter((r) => r.type === "CNAME");
    if (cname.length === 0) return { code: "NOERROR", values: [], policy: "none", reason: `The name exists, but has no ${q.type} record: an empty answer.`, records: [] };
    group = cname;
  }
  const states = new Map(group.map((r) => [r, healthOf(r, records, health, depth)] as const));
  const rows: TAnswerRecord[] = group.map((r) => ({ setId: r.setId, values: valuesOf(r, records, health, viewer, depth), share: null, healthy: states.get(r) ?? null, healthCheckId: r.healthCheckId, chosen: false, note: null }));
  const rowOf = (r: TRecord) => rows[group.indexOf(r)];
  const pick = (chosen: TRecord[], policy: TAws["policy"], reason: string): TAws => {
    for (const r of chosen) rowOf(r).chosen = true;
    for (const r of group) if (states.get(r) === false && !chosen.includes(r)) rowOf(r).note ??= "Unhealthy: left out";
    const values = [...new Set(chosen.flatMap((r) => rowOf(r).values))];
    return { code: "NOERROR", values, policy, reason: (wildcard ? `The wildcard ${group[0].name} matches. ` : "") + reason, records: rows };
  };
  if (group[0].type === "CNAME" && q.type !== "CNAME") return pick([group[0]], "cname", `A CNAME answers every type: the resolver then looks up ${rowOf(group[0]).values[0] ?? "its target"}.`);

  const policy = group[0].policy;
  const where = viewer.country ? (viewerOf(viewer.country)?.name ?? viewer.country) : null;
  switch (policy) {
    case "simple": {
      const r = group[0];
      const n = rowOf(r).values.length;
      if (r.alias) return pick([r], "simple", r.target?.kind === "record" ? `An alias to ${norm(r.alias.dnsName)}: every query gets that record's ${n === 1 ? "value" : `${n} values`}.` : `An alias to ${norm(r.alias.dnsName)}: AWS answers with that resource's IP addresses, which change as it scales.`);
      return pick([r], "simple", n > 1 ? `A simple record: every query gets all ${n} values, in a random order.` : "A simple record: every query gets its value.");
    }
    case "weighted": {
      const { pool, allDown } = poolOf(group, states);
      const total = pool.reduce((sum, r) => sum + (r.weight ?? 0), 0);
      for (const r of group) rowOf(r).share = pool.includes(r) ? (total === 0 ? 1 / pool.length : (r.weight ?? 0) / total) : 0;
      const best = pool.reduce((a, b) => ((rowOf(b).share ?? 0) > (rowOf(a).share ?? 0) ? b : a));
      const shares = pool.map((r) => `${pct(rowOf(r).share ?? 0)} ${label(r)}`).join(", ");
      return pick([best], "weighted", `${allDown ? "Every record is unhealthy, so Route 53 answers as if all were healthy. " : ""}Weighted: each query gets one record, in proportion to its weight (${shares}). Shown: the most likely.`);
    }
    case "failover": {
      const primary = group.find((r) => r.failover === "PRIMARY");
      const secondary = group.find((r) => r.failover === "SECONDARY");
      const p = primary ? (states.get(primary) ?? null) : null;
      if (primary && up(p)) return pick([primary], "failover", p === null ? "Failover: the primary has no health check, so Route 53 treats it as healthy and it always answers." : "Failover: the primary's health check is healthy, so the primary answers.");
      if (secondary && up(states.get(secondary) ?? null)) return pick([secondary], "failover", primary ? "Failover: the primary's health check is failing, so the secondary answers." : "Failover: there is no primary record, so the secondary answers.");
      if (primary) return pick([primary], "failover", secondary ? "Failover: both records are unhealthy, so Route 53 answers with the primary." : "Failover: the primary is unhealthy and there is no secondary, so Route 53 still answers with the primary.");
      return pick([group[0]], "failover", "Failover: no record is marked primary.");
    }
    case "latency": {
      const { pool, allDown } = poolOf(group, states);
      const lead = allDown ? "Every record is unhealthy, so Route 53 answers as if all were healthy. " : "";
      if (!viewer.region) return pick([pool[0]], "latency", `${lead}Latency: AWS answers with the record whose Region has the lowest latency for the viewer. Pick a viewer location to see it; shown: the first.`);
      const exact = pool.find((r) => r.region === viewer.region);
      if (exact) return pick([exact], "latency", `${lead}Latency: a viewer in ${where ?? viewer.region} is nearest ${viewer.region}, and a record serves that Region.`);
      const continent = continentOfRegion(viewer.region);
      const near = pool.find((r) => r.region && continentOfRegion(r.region) === continent);
      if (near) return pick([near], "latency", `${lead}Latency: no record serves ${viewer.region}. AWS measures which Region answers ${where ?? "the viewer"} fastest; the console takes ${near.region}, on the same continent.`);
      return pick([pool[0]], "latency", `${lead}Latency: no record serves a Region near ${where ?? viewer.region}. AWS answers with the fastest one it measures; shown: the first.`);
    }
    case "geolocation": {
      const continent = viewer.country ? (viewerOf(viewer.country)?.continent ?? null) : null;
      const levels: { location: string; what: string }[] = [
        ...(viewer.country ? [{ location: viewer.country, what: `the country ${where}` }] : []),
        ...(continent ? [{ location: `continent ${continent}`, what: `its continent (${continent})` }] : []),
        { location: "*", what: "the default record" },
      ];
      const skipped: string[] = [];
      for (const level of levels) {
        const r = group.find((x) => x.location === level.location);
        if (!r) continue;
        if (!up(states.get(r) ?? null)) {
          rowOf(r).note = "Unhealthy: Route 53 goes to the larger area";
          skipped.push(label(r));
          continue;
        }
        const lead = skipped.length ? `${skipped.join(", ")} ${skipped.length > 1 ? "are" : "is"} unhealthy. ` : "";
        return pick([r], "geolocation", viewer.country ? `${lead}Geolocation: the most specific record for a viewer in ${where} is ${level.what}.` : `${lead}Geolocation: pick a viewer location. A viewer whose location Route 53 can't tell gets the default record.`);
      }
      for (const r of group) if (states.get(r) === false) rowOf(r).note ??= "Unhealthy: left out";
      return { code: "NOERROR", values: [], policy: "geolocation", reason: `Geolocation: no record covers ${where ?? "a viewer of unknown location"} and there is no healthy default record, so Route 53 answers with no record.`, records: rows };
    }
    case "geoproximity": {
      const { pool } = poolOf(group, states);
      const near = (viewer.region && pool.find((r) => r.region === viewer.region)) || pool[0];
      return pick([near], "geoproximity", "Geoproximity: AWS answers with the nearest location, moved by each record's bias. The console doesn't map distances: it takes the record in the viewer's Region, else the first.");
    }
    case "multivalue": {
      const { pool, allDown } = poolOf(group, states);
      const chosen = pool.slice(0, 8);
      return pick(chosen, "multivalue", allDown ? "Multivalue: every record is unhealthy, so Route 53 answers with up to 8 of them anyway." : `Multivalue: up to 8 healthy records, each with its values (${chosen.length} here)${pool.length < group.length ? "; unhealthy ones are left out" : ""}.`);
    }
    case "ip":
      return pick([group[0]], "ip", "IP-based: Route 53 matches the viewer's IP address to a CIDR collection, which the console doesn't evaluate. Shown: the first record.");
  }
}
