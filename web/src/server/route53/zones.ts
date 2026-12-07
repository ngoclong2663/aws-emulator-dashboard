import "server-only";

import { paginateListDistributions } from "@aws-sdk/client-cloudfront";
import { paginateDescribeLoadBalancers } from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  ChangeResourceRecordSetsCommand,
  GetHostedZoneCommand,
  ListTagsForResourceCommand,
  paginateListHostedZones,
  type ResourceRecordSet,
  TestDNSAnswerCommand,
} from "@aws-sdk/client-route-53";

import type { TChangeBody, TRecordInput, TTestBody } from "@/features/route53/schemas/route53-schemas";
import type { TAliasTarget, TRecord, TTestResult, TZone, TZoneDetails } from "@/features/route53/types";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";
import { recordsOf } from "@/server/tags/diagram";
import { collect } from "@/server/vpc/shared";

import { answer } from "./answer";
import { healthOf } from "./health-checks";
import { plainName, recordOf, route53, zoneOf } from "./shared";

/** The hosted zone every CloudFront distribution's alias names. */
export const CLOUDFRONT_ZONE_ID = "Z2FDTNDATAQYW2";
const enc = encodeURIComponent;

export function listZones(): Promise<{ zones: TZone[] }> {
  return route53("ZONE_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const zones = (await collect(paginateListHostedZones({ client }, {}), (p) => p.HostedZones)).map(zoneOf);
    return { zones: zones.sort((a, b) => order(a.name, b.name) || order(a.id, b.id)) };
  });
}

/** This zone's own names, which an alias of the zone can point at. */
function recordTargets(zoneId: string, sets: ResourceRecordSet[]): TAliasTarget[] {
  const names = [...new Set(sets.filter((r) => r.Type === "A" || r.Type === "AAAA" || r.Type === "CNAME").map((r) => plainName(r.Name)))];
  return names.sort(order).map((name) => ({ kind: "record", label: name, dnsName: name, zoneId, href: `/route53/zone?id=${enc(zoneId)}` }));
}

/** Distributions and load balancers an alias can name; an unreadable service gives none. */
async function serviceTargets(): Promise<TAliasTarget[]> {
  const { cloudfront, elb } = await getClients();
  const [distributions, balancers] = await Promise.all([
    collect(paginateListDistributions({ client: cloudfront }, {}), (p) => p.DistributionList?.Items).catch(() => []),
    collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers).catch(() => []),
  ]);
  return [
    ...distributions.map((d): TAliasTarget => ({ kind: "distribution", label: `${d.Id ?? ""} (${d.DomainName ?? ""})`, dnsName: plainName(d.DomainName), zoneId: CLOUDFRONT_ZONE_ID, href: `/cloudfront/distribution?id=${enc(d.Id ?? "")}` })),
    ...balancers.map((b): TAliasTarget => ({ kind: "load-balancer", label: b.LoadBalancerName ?? "", dnsName: plainName(b.DNSName), zoneId: b.CanonicalHostedZoneId ?? "", href: `/ec2/load-balancers/view?arn=${enc(b.LoadBalancerArn ?? "")}` })),
  ].sort((a, b) => order(a.label, b.label));
}

export function getZone(id: string): Promise<TZoneDetails> {
  return route53("ZONE_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const out = await client.send(new GetHostedZoneCommand({ Id: id }));
    if (!out.HostedZone) throw new ApiError(404, "ZONE_NOT_FOUND", "The hosted zone does not exist");
    const [sets, services, tags] = await Promise.all([recordsOf(client, id), serviceTargets(), client.send(new ListTagsForResourceCommand({ ResourceType: "hostedzone", ResourceId: id }))]);
    const aliasTargets = [...services, ...recordTargets(id, sets)];
    return {
      ...zoneOf(out.HostedZone),
      nameServers: out.DelegationSet?.NameServers ?? [],
      vpcs: (out.VPCs ?? []).map((v) => ({ region: v.VPCRegion ?? "", id: v.VPCId ?? "" })),
      records: sets.map((r) => recordOf(r, aliasTargets)),
      aliasTargets,
      tags: (tags.ResourceTagSet?.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((a, b) => order(a.key, b.key)),
    };
  });
}

const inZone = (name: string, zone: string) => name === zone || name.endsWith(`.${zone}`);

/** The emulator's answer, and the one AWS would give from its documented rules. */
export function testRecord(body: TTestBody): Promise<TTestResult> {
  return route53("ZONE_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const zone = await client.send(new GetHostedZoneCommand({ Id: body.zoneId }));
    const zoneName = plainName(zone.HostedZone?.Name);
    const name = plainName(body.name);
    if (!inZone(name, zoneName)) throw new ApiError(400, "AWS_VALIDATION_ERROR", `${name} isn't in the zone ${zoneName}`, { fields: { name: [`A name in ${zoneName}`] } });
    const sets = await recordsOf(client, body.zoneId);
    const records: TRecord[] = sets.map((r) => recordOf(r, recordTargets(body.zoneId, sets)));
    const [emulator, health] = await Promise.all([
      client.send(new TestDNSAnswerCommand({ HostedZoneId: body.zoneId, RecordName: name, RecordType: body.type })),
      healthOf([...new Set(records.flatMap((r) => (r.healthCheckId ? [r.healthCheckId] : [])))]),
    ]);
    return {
      name,
      type: body.type,
      emulator: { code: emulator.ResponseCode ?? "", values: emulator.RecordData ?? [], nameServer: emulator.Nameserver ?? null },
      aws: answer(records, { name, type: body.type }, health, { country: body.country, region: body.region }),
    };
  });
}

function setOf(r: TRecordInput): ResourceRecordSet {
  const loc = r.location ?? "*";
  const geo = loc === "*" ? { CountryCode: "*" } : loc.startsWith("continent ") ? { ContinentCode: loc.slice("continent ".length) } : loc.includes("-") ? { CountryCode: loc.split("-")[0], SubdivisionCode: loc.split("-")[1] } : { CountryCode: loc };
  return {
    Name: r.name,
    Type: r.type,
    ...(r.alias ? { AliasTarget: { DNSName: r.alias.dnsName, HostedZoneId: r.alias.zoneId, EvaluateTargetHealth: r.alias.evaluateHealth } } : { TTL: r.ttl, ResourceRecords: r.values.map((Value) => ({ Value })) }),
    ...(r.policy !== "simple" ? { SetIdentifier: r.setId } : {}),
    ...(r.policy === "weighted" ? { Weight: r.weight } : {}),
    ...(r.policy === "latency" ? { Region: r.region as ResourceRecordSet["Region"] } : {}),
    ...(r.policy === "failover" ? { Failover: r.failover } : {}),
    ...(r.policy === "geolocation" ? { GeoLocation: geo } : {}),
    ...(r.policy === "multivalue" ? { MultiValueAnswer: true } : {}),
    ...(r.healthCheckId ? { HealthCheckId: r.healthCheckId } : {}),
  };
}

const identity = (r: TRecordInput) => `${plainName(r.name)} ${r.type} ${r.setId ?? ""}`;

/** One batch, so an edit is all or nothing: the same record is upserted, a renamed one deleted then created. */
export function changeRecords(body: TChangeBody): Promise<{ status: string }> {
  return route53("ZONE_NOT_FOUND", async () => {
    const { route53: client } = await getClients();
    const same = body.remove && body.put && identity(body.remove) === identity(body.put);
    const changes = [
      ...(body.remove && !same ? [{ Action: "DELETE" as const, ResourceRecordSet: setOf(body.remove) }] : []),
      ...(body.put ? [{ Action: "UPSERT" as const, ResourceRecordSet: setOf(body.put) }] : []),
    ];
    const out = await client.send(new ChangeResourceRecordSetsCommand({ HostedZoneId: body.zoneId, ChangeBatch: { Changes: changes } }));
    return { status: out.ChangeInfo?.Status ?? "" };
  });
}

