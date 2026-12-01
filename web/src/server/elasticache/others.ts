import "server-only";

import {
  paginateDescribeCacheParameterGroups,
  paginateDescribeCacheParameters,
  paginateDescribeServerlessCacheSnapshots,
  paginateDescribeSnapshots,
  paginateDescribeUserGroups,
  paginateDescribeUsers,
} from "@aws-sdk/client-elasticache";

import type { TParameter, TParameterGroup, TSnapshot, TSubnetGroup, TUser, TUserGroup } from "@/features/elasticache/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

import { order, subnetGroups } from "./shared";

const byName = <TItem extends { name: string }>(items: TItem[]) => items.sort((a, b) => order(a.name, b.name));
const byId = <TItem extends { id: string }>(items: TItem[]) => items.sort((a, b) => order(a.id, b.id));

/** Newest first. Memcached has none. */
export async function listSnapshots(): Promise<TSnapshot[]> {
  const { elasticache: client } = await getClients();
  const [own, serverless] = await Promise.all([
    collect(paginateDescribeSnapshots({ client }, {}), (p) => p.Snapshots),
    collect(paginateDescribeServerlessCacheSnapshots({ client }, {}), (p) => p.ServerlessCacheSnapshots),
  ]);
  const all: TSnapshot[] = [
    ...own.map((s) => ({
      name: s.SnapshotName ?? "",
      kind: s.ReplicationGroupId ? ("group" as const) : ("cluster" as const),
      sourceId: s.ReplicationGroupId || (s.CacheClusterId ?? ""),
      type: s.SnapshotSource ?? "",
      status: s.SnapshotStatus ?? "",
      engine: s.Engine ?? "",
      engineVersion: s.EngineVersion ?? "",
      nodeType: s.CacheNodeType ?? null,
      createdAt: s.NodeSnapshots?.[0]?.SnapshotCreateTime?.toISOString() ?? null,
    })),
    ...serverless.map((s) => ({
      name: s.ServerlessCacheSnapshotName ?? "",
      kind: "serverless" as const,
      sourceId: s.ServerlessCacheConfiguration?.ServerlessCacheName ?? "",
      type: s.SnapshotType ?? "",
      status: s.Status ?? "",
      engine: s.ServerlessCacheConfiguration?.Engine ?? "",
      engineVersion: s.ServerlessCacheConfiguration?.MajorEngineVersion ?? "",
      nodeType: null,
      createdAt: s.CreateTime?.toISOString() ?? null,
    })),
  ];
  return all.sort((a, b) => order(b.createdAt ?? "", a.createdAt ?? "") || order(a.name, b.name));
}

export async function listSubnetGroups(): Promise<TSubnetGroup[]> {
  return byName(
    (await subnetGroups()).map((g) => ({
      name: g.CacheSubnetGroupName ?? "",
      description: g.CacheSubnetGroupDescription ?? "",
      vpcId: g.VpcId || null,
      subnets: (g.Subnets ?? []).map((s) => ({ id: s.SubnetIdentifier ?? "", zone: s.SubnetAvailabilityZone?.Name ?? "" })).sort((a, b) => order(a.zone, b.zone) || order(a.id, b.id)),
    })),
  );
}

export async function listParameterGroups(): Promise<TParameterGroup[]> {
  const { elasticache: client } = await getClients();
  const all = await collect(paginateDescribeCacheParameterGroups({ client }, {}), (p) => p.CacheParameterGroups);
  return byName(all.map((g) => ({ name: g.CacheParameterGroupName ?? "", family: g.CacheParameterGroupFamily ?? "", description: g.Description ?? "" })));
}

export async function listParameters(name: string): Promise<TParameter[]> {
  const { elasticache: client } = await getClients();
  const all = await collect(paginateDescribeCacheParameters({ client }, { CacheParameterGroupName: name }), (p) => p.Parameters);
  return byName(
    all.map((p) => ({
      name: p.ParameterName ?? "",
      value: p.ParameterValue || null,
      source: p.Source ?? "",
      changeType: p.ChangeType ?? "",
      modifiable: p.IsModifiable ?? false,
      description: p.Description || null,
    })),
  );
}

export async function listUsers(): Promise<{ users: TUser[]; groups: TUserGroup[] }> {
  const { elasticache: client } = await getClients();
  const [users, groups] = await Promise.all([
    collect(paginateDescribeUsers({ client }, {}), (p) => p.Users),
    collect(paginateDescribeUserGroups({ client }, {}), (p) => p.UserGroups),
  ]);
  return {
    users: byId(
      users.map((u) => ({
        id: u.UserId ?? "",
        name: u.UserName ?? "",
        engine: u.Engine ?? "",
        status: u.Status ?? "",
        access: u.AccessString ?? "",
        authentication: u.Authentication?.Type ?? "",
        passwordCount: u.Authentication?.PasswordCount ?? 0,
        groupIds: [...(u.UserGroupIds ?? [])].sort(),
      })),
    ),
    groups: byId(
      groups.map((g) => ({
        id: g.UserGroupId ?? "",
        engine: g.Engine ?? "",
        status: g.Status ?? "",
        userIds: [...(g.UserIds ?? [])].sort(),
        replicationGroupIds: [...(g.ReplicationGroups ?? [])].sort(),
        serverlessCacheIds: [...(g.ServerlessCaches ?? [])].sort(),
      })),
    ),
  };
}
