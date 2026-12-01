import "server-only";

import { paginateDescribeSubnets, paginateDescribeTransitGatewayVpcAttachments } from "@aws-sdk/client-ec2";
import { DescribeMountTargetSecurityGroupsCommand, paginateDescribeFileSystems, paginateDescribeMountTargets } from "@aws-sdk/client-efs";
import { paginateDescribeServerlessCaches } from "@aws-sdk/client-elasticache";
import { paginateDescribeDBClusters, paginateDescribeDBInstances, paginateDescribeDBSubnetGroups } from "@aws-sdk/client-rds";

import type { TBlockerKind, TVpcDatabase } from "@/features/vpc/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./shared";

/** Something that lives in subnets without a network interface to show for it. */
export type TNetworkUser = { kind: TBlockerKind; id: string; description: string; vpcId: string; subnetIds: string[]; groupIds: string[]; database?: TVpcDatabase };

/** RDS and Aurora, and also DocumentDB and Neptune: the RDS API lists them all (measured). Cluster members are covered by their cluster. */
async function databases(): Promise<TNetworkUser[]> {
  const { rds } = await getClients();
  const [instances, clusters, groups] = await Promise.all([
    collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances),
    collect(paginateDescribeDBClusters({ client: rds }, {}), (p) => p.DBClusters),
    collect(paginateDescribeDBSubnetGroups({ client: rds }, {}), (p) => p.DBSubnetGroups),
  ]);
  const networkOf = (name: string | undefined) => {
    const group = groups.find((g) => g.DBSubnetGroupName === name);
    return { vpcId: group?.VpcId ?? "", subnetIds: (group?.Subnets ?? []).map((s) => s.SubnetIdentifier ?? "") };
  };
  const toDatabase = (cluster: boolean, id = "", engine = "", status = "", group?: string): TVpcDatabase => ({
    id,
    cluster,
    engine,
    status,
    subnetIds: networkOf(group).subnetIds.sort(),
  });
  const groupIds = (list: { VpcSecurityGroupId?: string }[] | undefined) => (list ?? []).map((g) => g.VpcSecurityGroupId ?? "");
  return [
    ...instances
      .filter((i) => !i.DBClusterIdentifier)
      .map((i) => ({
        kind: "database" as const,
        id: i.DBInstanceIdentifier ?? "",
        description: `database ${i.DBInstanceIdentifier}`,
        ...networkOf(i.DBSubnetGroup?.DBSubnetGroupName),
        groupIds: groupIds(i.VpcSecurityGroups),
        database: toDatabase(false, i.DBInstanceIdentifier, i.Engine, i.DBInstanceStatus, i.DBSubnetGroup?.DBSubnetGroupName),
      })),
    ...clusters.map((c) => ({
      kind: "database" as const,
      id: c.DBClusterIdentifier ?? "",
      description: `database cluster ${c.DBClusterIdentifier}`,
      ...networkOf(c.DBSubnetGroup),
      groupIds: groupIds(c.VpcSecurityGroups),
      database: toDatabase(true, c.DBClusterIdentifier, c.Engine, c.Status, c.DBSubnetGroup),
    })),
  ];
}

/** Without their security groups: those take a call for each target. */
async function mountTargets(): Promise<TNetworkUser[]> {
  const { efs } = await getClients();
  const systems = await collect(paginateDescribeFileSystems({ client: efs }, {}), (p) => p.FileSystems);
  const perSystem = await Promise.all(
    systems.map((s) => collect(paginateDescribeMountTargets({ client: efs }, { FileSystemId: s.FileSystemId }), (p) => p.MountTargets)),
  );
  return perSystem.flat().map((m) => ({
    kind: "mount-target",
    id: m.MountTargetId ?? "",
    description: `mount target of file system ${m.FileSystemId}`,
    vpcId: m.VpcId ?? "",
    subnetIds: [m.SubnetId ?? ""],
    groupIds: [],
  }));
}

async function gatewayAttachments(): Promise<TNetworkUser[]> {
  const { ec2 } = await getClients();
  const all = await collect(paginateDescribeTransitGatewayVpcAttachments({ client: ec2 }, {}), (p) => p.TransitGatewayVpcAttachments);
  return all
    .filter((a) => !["deleted", "deleting", "rejected", "failed"].includes(a.State ?? ""))
    .map((a) => ({
      kind: "transit-gateway",
      id: a.TransitGatewayAttachmentId ?? "",
      description: `transit gateway attachment ${a.TransitGatewayAttachmentId}`,
      vpcId: a.VpcId ?? "",
      subnetIds: a.SubnetIds ?? [],
      groupIds: [],
    }));
}

/** Clusters and replication groups have interfaces, serverless caches don't. They name their subnets, not their VPC. */
async function serverlessCaches(): Promise<TNetworkUser[]> {
  const { ec2, elasticache } = await getClients();
  const all = await collect(paginateDescribeServerlessCaches({ client: elasticache }, {}), (p) => p.ServerlessCaches);
  if (all.length === 0) return [];
  const subnets = await collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets);
  return all.map((c) => ({
    kind: "serverless-cache",
    id: c.ServerlessCacheName ?? "",
    description: `serverless cache ${c.ServerlessCacheName}`,
    vpcId: subnets.find((s) => c.SubnetIds?.includes(s.SubnetId ?? ""))?.VpcId ?? "",
    subnetIds: c.SubnetIds ?? [],
    groupIds: c.SecurityGroupIds ?? [],
  }));
}

/** In the emulator none of these has a network interface, so EC2 would delete the network under them (measured). */
export async function networkUsers(): Promise<TNetworkUser[]> {
  return (await Promise.all([databases(), mountTargets(), gatewayAttachments(), serverlessCaches()])).flat();
}

const inUse = (what: string, users: TNetworkUser[]) =>
  new ApiError(409, "DEPENDENCY_VIOLATION", `${what} is used by ${users.map((u) => u.description).sort().join(", ")}`, {
    blockers: users.map((u) => ({ id: u.id, kind: u.kind })).sort((a, b) => (a.id < b.id ? -1 : 1)),
  });

/** A database can be in any subnet of its group, so all of them are kept. */
export async function assertSubnetUnused(id: string): Promise<void> {
  const users = (await networkUsers()).filter((u) => u.subnetIds.includes(id));
  if (users.length) throw inUse("The subnet", users);
}

export async function assertGroupUnused(id: string): Promise<void> {
  const { efs } = await getClients();
  const all = await networkUsers();
  const withGroups = await Promise.all(
    all.map(async (u) =>
      u.kind === "mount-target"
        ? { ...u, groupIds: (await efs.send(new DescribeMountTargetSecurityGroupsCommand({ MountTargetId: u.id }))).SecurityGroups ?? [] }
        : u,
    ),
  );
  const users = withGroups.filter((u) => u.groupIds.includes(id));
  if (users.length) throw inUse("The security group", users);
}
