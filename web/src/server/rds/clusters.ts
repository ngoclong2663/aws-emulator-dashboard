import "server-only";

import { DescribeDBClustersCommand, paginateDescribeDBClusters, paginateDescribeDBSubnetGroups, type DBCluster, type DBSubnetGroup } from "@aws-sdk/client-rds";

import type { TCluster, TClusterDetails } from "@/features/rds/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { byId, eventsOf, groupIdsOf, subnetIdsOf, toPairs } from "./shared";

/** A cluster only has its subnet group's name. */
export async function subnetGroups(): Promise<DBSubnetGroup[]> {
  const { rds } = await getClients();
  return collect(paginateDescribeDBSubnetGroups({ client: rds }, {}), (p) => p.DBSubnetGroups);
}

const groupOf = (c: DBCluster, groups: DBSubnetGroup[]) => groups.find((g) => g.DBSubnetGroupName === c.DBSubnetGroup);

const toCluster = (c: DBCluster, groups: DBSubnetGroup[]): TCluster => ({
  id: c.DBClusterIdentifier ?? "",
  engine: c.Engine ?? "",
  engineVersion: c.EngineVersion ?? "",
  status: c.Status ?? "",
  vpcId: groupOf(c, groups)?.VpcId || null,
  port: c.Port ?? null,
  members: byId((c.DBClusterMembers ?? []).map((m) => ({ id: m.DBInstanceIdentifier ?? "", writer: m.IsClusterWriter ?? false }))),
  createdAt: c.ClusterCreateTime?.toISOString() ?? null,
});

/** Aurora, and also DocumentDB and Neptune. */
export async function listClusters(vpc?: string): Promise<TCluster[]> {
  const { rds } = await getClients();
  const [all, groups] = await Promise.all([collect(paginateDescribeDBClusters({ client: rds }, {}), (p) => p.DBClusters), subnetGroups()]);
  return byId(all.map((c) => toCluster(c, groups)).filter((c) => !vpc || c.vpcId === vpc));
}

export async function getCluster(id: string): Promise<TClusterDetails> {
  const { rds } = await getClients();
  const c = (await rds.send(new DescribeDBClustersCommand({ DBClusterIdentifier: id }))).DBClusters?.[0];
  if (!c) throw new ApiError(404, "DATABASE_NOT_FOUND", "The database does not exist");
  const [groups, events] = await Promise.all([subnetGroups(), eventsOf(id, "db-cluster")]);
  return {
    ...toCluster(c, groups),
    subnetGroup: c.DBSubnetGroup || null,
    subnetIds: subnetIdsOf(groupOf(c, groups)),
    securityGroupIds: groupIdsOf(c.VpcSecurityGroups),
    arn: c.DBClusterArn ?? "",
    databaseName: c.DatabaseName || null,
    username: c.MasterUsername ?? "",
    secretArn: c.MasterUserSecret?.SecretArn || null,
    encrypted: c.StorageEncrypted ?? false,
    deletionProtection: c.DeletionProtection ?? false,
    httpEndpoint: c.HttpEndpointEnabled ?? false,
    backupDays: c.BackupRetentionPeriod ?? 0,
    parameterGroup: c.DBClusterParameterGroup || null,
    tags: toPairs(c.TagList),
    events,
  };
}
