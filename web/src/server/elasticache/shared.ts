import "server-only";

import { paginateDescribeSecurityGroupRules, paginateDescribeSubnets } from "@aws-sdk/client-ec2";
import {
  ListTagsForResourceCommand,
  paginateDescribeCacheClusters,
  paginateDescribeCacheSubnetGroups,
  paginateDescribeEvents,
  paginateDescribeReplicationGroups,
  paginateDescribeServerlessCaches,
  type CacheCluster,
  type CacheSubnetGroup,
  type Endpoint,
  type ReplicationGroup,
  type ServerlessCache,
  type SourceType,
} from "@aws-sdk/client-elasticache";

import type { TEndpoint, TEvent, TPair } from "@/features/elasticache/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

export const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const replicationGroups = async (id?: string): Promise<ReplicationGroup[]> => {
  const { elasticache: client } = await getClients();
  return collect(paginateDescribeReplicationGroups({ client }, { ReplicationGroupId: id }), (p) => p.ReplicationGroups);
};
/** With their nodes. Those of replication groups too. */
export const cacheClusters = async (id?: string): Promise<CacheCluster[]> => {
  const { elasticache: client } = await getClients();
  return collect(paginateDescribeCacheClusters({ client }, { CacheClusterId: id, ShowCacheNodeInfo: true }), (p) => p.CacheClusters);
};
export const serverlessCaches = async (name?: string): Promise<ServerlessCache[]> => {
  const { elasticache: client } = await getClients();
  return collect(paginateDescribeServerlessCaches({ client }, { ServerlessCacheName: name }), (p) => p.ServerlessCaches);
};
export const subnetGroups = async (): Promise<CacheSubnetGroup[]> => {
  const { elasticache: client } = await getClients();
  return collect(paginateDescribeCacheSubnetGroups({ client }, {}), (p) => p.CacheSubnetGroups);
};

/** A serverless cache names its subnets, not its VPC. */
export async function vpcOfSubnets(): Promise<Map<string, string>> {
  const { ec2 } = await getClients();
  const all = await collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets);
  return new Map(all.map((s) => [s.SubnetId ?? "", s.VpcId ?? ""]));
}

/** Memcached, and caches beyond the emulator's port range, get an AWS-like name that nothing answers (measured). */
export const toEndpoint = (e: Endpoint | undefined): TEndpoint | null => (e?.Address ? { address: e.Address, port: e.Port ?? 0, served: !e.Address.endsWith(".amazonaws.com") } : null);

/** The emulator enforces security groups by the port asked for, whatever the source (measured). Without groups everyone gets in. */
export async function letsIn(groupIds: string[]): Promise<boolean> {
  if (groupIds.length === 0) return true;
  const { ec2 } = await getClients();
  const rules = await collect(paginateDescribeSecurityGroupRules({ client: ec2 }, { Filters: [{ Name: "group-id", Values: groupIds }] }), (p) => p.SecurityGroupRules);
  return rules.some((r) => !r.IsEgress && (r.IpProtocol === "-1" || (r.IpProtocol === "tcp" && (r.FromPort ?? 0) <= 6379 && (r.ToPort ?? 0) >= 6379)));
}

/** AWS refuses to list them while the cache changes. */
export async function tagsOf(arn: string | undefined): Promise<TPair[]> {
  const { elasticache } = await getClients();
  try {
    const tags = (await elasticache.send(new ListTagsForResourceCommand({ ResourceName: arn }))).TagList ?? [];
    return tags.map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((a, b) => order(a.key, b.key));
  } catch {
    return [];
  }
}

/** The last day's events, newest first. */
export async function eventsOf(id: string, type: SourceType): Promise<TEvent[]> {
  const { elasticache: client } = await getClients();
  const found = await collect(paginateDescribeEvents({ client }, { SourceIdentifier: id, SourceType: type, Duration: 1440 }), (p) => p.Events);
  return found.map((e) => ({ at: e.Date?.toISOString() ?? null, message: e.Message ?? "" })).sort((a, b) => order(b.at ?? "", a.at ?? ""));
}
