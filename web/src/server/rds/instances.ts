import "server-only";

import {
  DescribeDBInstancesCommand,
  DownloadDBLogFilePortionCommand,
  paginateDescribeDBInstances,
  paginateDescribeDBLogFiles,
  type DBInstance,
  type PendingModifiedValues,
} from "@aws-sdk/client-rds";

import type { TInstance, TInstanceDetails, TLogFile, TPair } from "@/features/rds/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { byId, eventsOf, groupIdsOf, subnetIdsOf, toPairs } from "./shared";

const toInstance = (i: DBInstance): TInstance => ({
  id: i.DBInstanceIdentifier ?? "",
  engine: i.Engine ?? "",
  engineVersion: i.EngineVersion ?? "",
  status: i.DBInstanceStatus ?? "",
  instanceClass: i.DBInstanceClass ?? "",
  clusterId: i.DBClusterIdentifier || null,
  vpcId: i.DBSubnetGroup?.VpcId || null,
  availabilityZone: i.AvailabilityZone || null,
  multiAz: i.MultiAZ ?? false,
  port: i.Endpoint?.Port ?? null,
  storage: i.AllocatedStorage ?? 0,
  createdAt: i.InstanceCreateTime?.toISOString() ?? null,
});

/** Passwords are only ever masked by AWS, and not even that is passed on. */
function toPending(p: PendingModifiedValues | undefined): TPair[] {
  const all: [string, unknown][] = [
    ["Class", p?.DBInstanceClass],
    ["Storage (GiB)", p?.AllocatedStorage],
    ["Storage type", p?.StorageType],
    ["Provisioned IOPS", p?.Iops],
    ["Engine version", p?.EngineVersion],
    ["Multi-AZ", p?.MultiAZ === undefined ? undefined : p.MultiAZ ? "On" : "Off"],
    ["Backups (days)", p?.BackupRetentionPeriod],
    ["Identifier", p?.DBInstanceIdentifier],
    ["Port", p?.Port],
    ["Master password", p?.MasterUserPassword ? "Changes" : undefined],
  ];
  return all.flatMap(([key, value]) => (value === undefined || value === null ? [] : [{ key, value: String(value) }]));
}

export async function listInstances(vpc?: string): Promise<TInstance[]> {
  const { rds } = await getClients();
  const all = await collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances);
  return byId(all.map(toInstance).filter((i) => !vpc || i.vpcId === vpc));
}

async function logsOf(id: string): Promise<TLogFile[]> {
  const { rds } = await getClients();
  const files = await collect(paginateDescribeDBLogFiles({ client: rds }, { DBInstanceIdentifier: id }), (p) => p.DescribeDBLogFiles);
  return files
    .map((f) => ({ name: f.LogFileName ?? "", size: f.Size ?? 0, writtenAt: f.LastWritten ? new Date(f.LastWritten).toISOString() : null }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

export async function getInstance(id: string): Promise<TInstanceDetails> {
  const { rds } = await getClients();
  const i = (await rds.send(new DescribeDBInstancesCommand({ DBInstanceIdentifier: id }))).DBInstances?.[0];
  if (!i) throw new ApiError(404, "DATABASE_NOT_FOUND", "The database does not exist");
  const [events, logs] = await Promise.all([eventsOf(id, "db-instance"), logsOf(id)]);
  return {
    ...toInstance(i),
    subnetGroup: i.DBSubnetGroup?.DBSubnetGroupName || null,
    subnetIds: subnetIdsOf(i.DBSubnetGroup),
    securityGroupIds: groupIdsOf(i.VpcSecurityGroups),
    arn: i.DBInstanceArn ?? "",
    databaseName: i.DBName || null,
    username: i.MasterUsername ?? "",
    secretArn: i.MasterUserSecret?.SecretArn || null,
    storageType: i.StorageType ?? "",
    encrypted: i.StorageEncrypted ?? false,
    publiclyAccessible: i.PubliclyAccessible ?? false,
    deletionProtection: i.DeletionProtection ?? false,
    backupDays: i.BackupRetentionPeriod ?? 0,
    backupWindow: i.PreferredBackupWindow ?? "",
    maintenanceWindow: i.PreferredMaintenanceWindow ?? "",
    parameterGroups: (i.DBParameterGroups ?? []).map((g) => ({ name: g.DBParameterGroupName ?? "", status: g.ParameterApplyStatus ?? "" })),
    pending: toPending(i.PendingModifiedValues),
    replicaOf: i.ReadReplicaSourceDBInstanceIdentifier || null,
    replicas: [...(i.ReadReplicaDBInstanceIdentifiers ?? [])].sort(),
    tags: toPairs(i.TagList),
    events,
    logs,
  };
}

export async function getLog(id: string, file: string): Promise<{ text: string }> {
  const { rds } = await getClients();
  return { text: (await rds.send(new DownloadDBLogFilePortionCommand({ DBInstanceIdentifier: id, LogFileName: file }))).LogFileData ?? "" };
}
