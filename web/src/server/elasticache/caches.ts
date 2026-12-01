import "server-only";

import type { CacheCluster, CacheSubnetGroup, NodeGroup, ReplicationGroup, ServerlessCache } from "@aws-sdk/client-elasticache";

import type { TCache, TCacheDetails, TCacheKind, TNode, TPair, TShard } from "@/features/elasticache/types";
import { ApiError } from "@/server/http/api-error";

import { cacheClusters, eventsOf, letsIn, order, replicationGroups, serverlessCaches, subnetGroups, tagsOf, toEndpoint, vpcOfSubnets } from "./shared";

const missing = () => new ApiError(404, "CACHE_NOT_FOUND", "The cache does not exist");
const groupOf = (c: CacheCluster | undefined, groups: CacheSubnetGroup[]) => groups.find((g) => g.CacheSubnetGroupName === c?.CacheSubnetGroupName);
const subnetIdsOf = (g: CacheSubnetGroup | undefined) => (g?.Subnets ?? []).map((s) => s.SubnetIdentifier ?? "").sort();
const membersOf = (g: ReplicationGroup, clusters: CacheCluster[]) =>
  clusters.filter((c) => c.ReplicationGroupId === g.ReplicationGroupId).sort((a, b) => order(a.CacheClusterId ?? "", b.CacheClusterId ?? ""));
const vpcOf = (c: ServerlessCache, vpcs: Map<string, string>) => c.SubnetIds?.map((id) => vpcs.get(id)).find(Boolean) ?? null;

/** Its version and network are those of its nodes. */
const toGroup = (g: ReplicationGroup, members: CacheCluster[], groups: CacheSubnetGroup[]): TCache => ({
  id: g.ReplicationGroupId ?? "",
  kind: "group",
  engine: g.Engine ?? members[0]?.Engine ?? "",
  engineVersion: members[0]?.EngineVersion ?? "",
  status: g.Status ?? "",
  nodeType: g.CacheNodeType ?? null,
  shardCount: g.NodeGroups?.length ?? 0,
  nodeCount: g.MemberClusters?.length ?? 0,
  clusterMode: g.ClusterEnabled ?? false,
  vpcId: groupOf(members[0], groups)?.VpcId || null,
  createdAt: g.ReplicationGroupCreateTime?.toISOString() ?? null,
});

const toCluster = (c: CacheCluster, groups: CacheSubnetGroup[]): TCache => ({
  id: c.CacheClusterId ?? "",
  kind: "cluster",
  engine: c.Engine ?? "",
  engineVersion: c.EngineVersion ?? "",
  status: c.CacheClusterStatus ?? "",
  nodeType: c.CacheNodeType ?? null,
  shardCount: 1,
  nodeCount: c.NumCacheNodes ?? 0,
  clusterMode: false,
  vpcId: groupOf(c, groups)?.VpcId || null,
  createdAt: c.CacheClusterCreateTime?.toISOString() ?? null,
});

const toServerless = (c: ServerlessCache, vpcs: Map<string, string>): TCache => ({
  id: c.ServerlessCacheName ?? "",
  kind: "serverless",
  engine: c.Engine ?? "",
  engineVersion: c.FullEngineVersion ?? "",
  status: c.Status ?? "",
  nodeType: null,
  shardCount: 0,
  nodeCount: 0,
  clusterMode: false,
  vpcId: vpcOf(c, vpcs),
  createdAt: c.CreateTime?.toISOString() ?? null,
});

/** `subnetIds`: where it may live. `memberIds`: the clusters behind its network interfaces. */
export type TPlacedCache = TCache & { subnetIds: string[]; memberIds: string[] };

/** Nodes of replication groups are left out: they show inside their group. */
export async function placedCaches(): Promise<TPlacedCache[]> {
  const [groups, clusters, serverless, networks] = await Promise.all([replicationGroups(), cacheClusters(), serverlessCaches(), subnetGroups()]);
  const vpcs = serverless.length ? await vpcOfSubnets() : new Map<string, string>();
  const all: TPlacedCache[] = [
    ...groups.map((g) => {
      const members = membersOf(g, clusters);
      return { ...toGroup(g, members, networks), subnetIds: subnetIdsOf(groupOf(members[0], networks)), memberIds: g.MemberClusters ?? [] };
    }),
    ...clusters
      .filter((c) => !c.ReplicationGroupId)
      .map((c) => ({ ...toCluster(c, networks), subnetIds: subnetIdsOf(groupOf(c, networks)), memberIds: [c.CacheClusterId ?? ""] })),
    ...serverless.map((c) => ({ ...toServerless(c, vpcs), subnetIds: [...(c.SubnetIds ?? [])].sort(), memberIds: [] })),
  ];
  return all.sort((a, b) => order(`${a.id} ${a.kind}`, `${b.id} ${b.kind}`));
}

export async function listCaches(vpc?: string): Promise<TCache[]> {
  const all = await placedCaches();
  return all.filter((c) => !vpc || c.vpcId === vpc).map((c) => ({
    id: c.id,
    kind: c.kind,
    engine: c.engine,
    engineVersion: c.engineVersion,
    status: c.status,
    nodeType: c.nodeType,
    shardCount: c.shardCount,
    nodeCount: c.nodeCount,
    clusterMode: c.clusterMode,
    vpcId: c.vpcId,
    createdAt: c.createdAt,
  }));
}

const given = (pairs: [string, string | number | undefined][]): TPair[] => pairs.flatMap(([key, value]) => (value === undefined || value === "" ? [] : [{ key, value: String(value) }]));

/** The node behind a member: one cluster is one node, except for Memcached. */
const toNode = (cluster: CacheCluster | undefined, id: string, role: string | null): TNode => ({
  id,
  role,
  zone: cluster?.PreferredAvailabilityZone ?? null,
  status: cluster?.CacheClusterStatus ?? "",
  endpoint: toEndpoint(cluster?.CacheNodes?.[0]?.Endpoint),
});

const toShard = (s: NodeGroup, members: CacheCluster[]): TShard => ({
  id: s.NodeGroupId ?? "",
  slots: s.Slots || null,
  status: s.Status ?? "",
  nodes: (s.NodeGroupMembers ?? [])
    .map((m) =>
      toNode(
        members.find((c) => c.CacheClusterId === m.CacheClusterId),
        m.CacheClusterId ?? "",
        m.CurrentRole || null,
      ),
    )
    .sort((a, b) => order(a.id, b.id)),
});

const parameterGroupOf = (c: CacheCluster | undefined) =>
  c?.CacheParameterGroup ? { name: c.CacheParameterGroup.CacheParameterGroupName ?? "", status: c.CacheParameterGroup.ParameterApplyStatus ?? "" } : null;
const securityGroupIdsOf = (c: CacheCluster | undefined) => (c?.SecurityGroups ?? []).map((g) => g.SecurityGroupId ?? "").sort();

async function getGroup(id: string): Promise<TCacheDetails> {
  const [found, clusters, networks, events] = await Promise.all([replicationGroups(id), cacheClusters(), subnetGroups(), eventsOf(id, "replication-group")]);
  const g = found[0];
  if (!g) throw missing();
  const members = membersOf(g, clusters);
  const [first] = members;
  const shards = (g.NodeGroups ?? []).map((s) => toShard(s, members)).sort((a, b) => order(a.id, b.id));
  const securityGroupIds = securityGroupIdsOf(first);
  const served = shards.some((s) => s.nodes.some((n) => n.endpoint?.served));
  const pending = g.PendingModifiedValues;
  return {
    ...toGroup(g, members, networks),
    description: g.Description?.trim() || null,
    arn: g.ARN ?? "",
    groupId: null,
    subnetGroup: first?.CacheSubnetGroupName || null,
    subnetIds: subnetIdsOf(groupOf(first, networks)),
    securityGroupIds,
    access: served ? await letsIn(securityGroupIds) : null,
    primary: g.ClusterEnabled ? null : toEndpoint(g.NodeGroups?.[0]?.PrimaryEndpoint),
    reader: g.ClusterEnabled ? null : toEndpoint(g.NodeGroups?.[0]?.ReaderEndpoint),
    configuration: g.ClusterEnabled ? toEndpoint(g.ConfigurationEndpoint) : null,
    shards,
    tls: g.TransitEncryptionEnabled ?? false,
    auth: g.UserGroupIds?.length ? "users" : g.AuthTokenEnabled ? "token" : "none",
    userGroupIds: [...(g.UserGroupIds ?? [])].sort(),
    encrypted: g.AtRestEncryptionEnabled ?? false,
    automaticFailover: g.AutomaticFailover === "enabled" || g.AutomaticFailover === "enabling",
    multiAz: g.MultiAZ === "enabled",
    backupDays: g.SnapshotRetentionLimit ?? 0,
    backupWindow: g.SnapshotWindow || null,
    maintenanceWindow: first?.PreferredMaintenanceWindow || null,
    parameterGroup: parameterGroupOf(first),
    pending: given([
      ["AUTH token", pending?.AuthTokenStatus],
      ["Automatic failover", pending?.AutomaticFailoverStatus],
      ["New primary", pending?.PrimaryClusterId],
      ["Users added", pending?.UserGroups?.UserGroupIdsToAdd?.join(", ")],
      ["Users removed", pending?.UserGroups?.UserGroupIdsToRemove?.join(", ")],
    ]),
    tags: await tagsOf(g.ARN),
    events,
  };
}

async function getCluster(id: string): Promise<TCacheDetails> {
  const [found, networks, events] = await Promise.all([cacheClusters(id), subnetGroups(), eventsOf(id, "cache-cluster")]);
  const c = found[0];
  if (!c) throw missing();
  const memcached = c.Engine === "memcached";
  const nodes = (c.CacheNodes ?? [])
    .map((n): TNode => ({ id: n.CacheNodeId ?? "", role: null, zone: n.CustomerAvailabilityZone ?? null, status: n.CacheNodeStatus ?? "", endpoint: toEndpoint(n.Endpoint) }))
    .sort((a, b) => order(a.id, b.id));
  const securityGroupIds = securityGroupIdsOf(c);
  const pending = c.PendingModifiedValues;
  return {
    ...toCluster(c, networks),
    description: null,
    arn: c.ARN ?? "",
    groupId: c.ReplicationGroupId || null,
    subnetGroup: c.CacheSubnetGroupName || null,
    subnetIds: subnetIdsOf(groupOf(c, networks)),
    securityGroupIds,
    access: nodes.some((n) => n.endpoint?.served) ? await letsIn(securityGroupIds) : null,
    primary: memcached ? null : (nodes[0]?.endpoint ?? null),
    reader: null,
    configuration: memcached ? toEndpoint(c.ConfigurationEndpoint) : null,
    shards: [{ id: "", slots: null, status: c.CacheClusterStatus ?? "", nodes }],
    tls: c.TransitEncryptionEnabled ?? false,
    auth: c.AuthTokenEnabled ? "token" : "none",
    userGroupIds: [],
    encrypted: c.AtRestEncryptionEnabled ?? false,
    automaticFailover: false,
    multiAz: false,
    backupDays: c.SnapshotRetentionLimit ?? 0,
    backupWindow: c.SnapshotWindow || null,
    maintenanceWindow: c.PreferredMaintenanceWindow || null,
    parameterGroup: parameterGroupOf(c),
    pending: given([
      ["AUTH token", pending?.AuthTokenStatus],
      ["Node type", pending?.CacheNodeType],
      ["Nodes", pending?.NumCacheNodes],
      ["Engine version", pending?.EngineVersion],
    ]),
    tags: await tagsOf(c.ARN),
    events,
  };
}

async function getServerless(id: string): Promise<TCacheDetails> {
  const [found, vpcs, events] = await Promise.all([serverlessCaches(id), vpcOfSubnets(), eventsOf(id, "serverless-cache")]);
  const c = found[0];
  if (!c) throw missing();
  const primary = toEndpoint(c.Endpoint);
  const securityGroupIds = [...(c.SecurityGroupIds ?? [])].sort();
  return {
    ...toServerless(c, vpcs),
    description: c.Description?.trim() || null,
    arn: c.ARN ?? "",
    groupId: null,
    subnetGroup: null,
    subnetIds: [...(c.SubnetIds ?? [])].sort(),
    securityGroupIds,
    access: primary?.served ? await letsIn(securityGroupIds) : null,
    primary,
    reader: toEndpoint(c.ReaderEndpoint),
    configuration: null,
    shards: [],
    // Always, for serverless caches.
    tls: true,
    auth: c.UserGroupId ? "users" : "none",
    userGroupIds: c.UserGroupId ? [c.UserGroupId] : [],
    encrypted: true,
    automaticFailover: false,
    multiAz: false,
    backupDays: c.SnapshotRetentionLimit ?? 0,
    backupWindow: c.DailySnapshotTime || null,
    maintenanceWindow: null,
    parameterGroup: null,
    pending: [],
    tags: await tagsOf(c.ARN),
    events,
  };
}

const GET: Record<TCacheKind, (id: string) => Promise<TCacheDetails>> = { group: getGroup, cluster: getCluster, serverless: getServerless };
export const getCache = (kind: TCacheKind, id: string) => GET[kind](id);
