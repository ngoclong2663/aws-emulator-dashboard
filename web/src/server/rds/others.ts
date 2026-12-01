import "server-only";

import { paginateDescribeDBClusterSnapshots, paginateDescribeDBParameterGroups, paginateDescribeDBParameters, paginateDescribeDBSnapshots } from "@aws-sdk/client-rds";

import type { TParameter, TParameterGroup, TSnapshot, TSubnetGroup } from "@/features/rds/types";
import { getClients } from "@/server/emulator/clients";
import { collect } from "@/server/vpc/shared";

import { subnetGroups } from "./clusters";

const byName = <TItem extends { name: string }>(items: TItem[]) => items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** Newest first. */
export async function listSnapshots(): Promise<TSnapshot[]> {
  const { rds } = await getClients();
  const [instances, clusters] = await Promise.all([
    collect(paginateDescribeDBSnapshots({ client: rds }, {}), (p) => p.DBSnapshots),
    collect(paginateDescribeDBClusterSnapshots({ client: rds }, {}), (p) => p.DBClusterSnapshots),
  ]);
  const all: TSnapshot[] = [
    ...instances.map((s) => ({
      id: s.DBSnapshotIdentifier ?? "",
      kind: "instance" as const,
      sourceId: s.DBInstanceIdentifier ?? "",
      type: s.SnapshotType ?? "",
      status: s.Status ?? "",
      engine: s.Engine ?? "",
      engineVersion: s.EngineVersion ?? "",
      storage: s.AllocatedStorage ?? 0,
      encrypted: s.Encrypted ?? false,
      createdAt: s.SnapshotCreateTime?.toISOString() ?? null,
    })),
    ...clusters.map((s) => ({
      id: s.DBClusterSnapshotIdentifier ?? "",
      kind: "cluster" as const,
      sourceId: s.DBClusterIdentifier ?? "",
      type: s.SnapshotType ?? "",
      status: s.Status ?? "",
      engine: s.Engine ?? "",
      engineVersion: s.EngineVersion ?? "",
      storage: s.AllocatedStorage ?? 0,
      encrypted: s.StorageEncrypted ?? false,
      createdAt: s.SnapshotCreateTime?.toISOString() ?? null,
    })),
  ];
  const key = (s: TSnapshot) => s.createdAt ?? "";
  return all.sort((a, b) => (key(a) === key(b) ? (a.id < b.id ? -1 : 1) : key(a) < key(b) ? 1 : -1));
}

export async function listSubnetGroups(): Promise<TSubnetGroup[]> {
  return byName(
    (await subnetGroups()).map((g) => ({
      name: g.DBSubnetGroupName ?? "",
      description: g.DBSubnetGroupDescription ?? "",
      status: g.SubnetGroupStatus ?? "",
      vpcId: g.VpcId || null,
      subnets: (g.Subnets ?? []).map((s) => ({ id: s.SubnetIdentifier ?? "", zone: s.SubnetAvailabilityZone?.Name ?? "" })).sort((a, b) => (a.zone + a.id < b.zone + b.id ? -1 : 1)),
    })),
  );
}

export async function listParameterGroups(): Promise<TParameterGroup[]> {
  const { rds } = await getClients();
  const all = await collect(paginateDescribeDBParameterGroups({ client: rds }, {}), (p) => p.DBParameterGroups);
  return byName(all.map((g) => ({ name: g.DBParameterGroupName ?? "", family: g.DBParameterGroupFamily ?? "", description: g.Description ?? "" })));
}

export async function listParameters(name: string): Promise<TParameter[]> {
  const { rds } = await getClients();
  const all = await collect(paginateDescribeDBParameters({ client: rds }, { DBParameterGroupName: name }), (p) => p.Parameters);
  return byName(
    all.map((p) => ({
      name: p.ParameterName ?? "",
      value: p.ParameterValue || null,
      source: p.Source ?? "",
      applyType: p.ApplyType ?? "",
      modifiable: p.IsModifiable ?? false,
      description: p.Description || null,
    })),
  );
}
