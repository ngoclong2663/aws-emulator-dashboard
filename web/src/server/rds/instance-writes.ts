import "server-only";

import {
  CreateDBInstanceCommand,
  DeleteDBInstanceCommand,
  DescribeDBInstancesCommand,
  ModifyDBInstanceCommand,
  RebootDBInstanceCommand,
  StartDBInstanceCommand,
  StopDBInstanceCommand,
  type DBInstance,
} from "@aws-sdk/client-rds";

import type { TCreateDatabaseBody, TInstanceAction, TModifyInstanceBody } from "@/features/rds/schemas/rds-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { explained, fieldError, invalidState } from "./errors";
import { networkOf } from "./network";

export async function findInstance(id: string): Promise<DBInstance> {
  const { rds } = await getClients();
  const found = (await rds.send(new DescribeDBInstancesCommand({ DBInstanceIdentifier: id }))).DBInstances?.[0];
  if (!found) throw new ApiError(404, "DATABASE_NOT_FOUND", "The database does not exist");
  return found;
}

/** The password is made and kept by Secrets Manager: none passes through here. */
export async function createDatabase(body: TCreateDatabaseBody): Promise<{ id: string }> {
  const { rds } = await getClients();
  const network = await networkOf(body);
  await explained(
    rds.send(
      new CreateDBInstanceCommand({
        DBInstanceIdentifier: body.id,
        Engine: body.engine,
        EngineVersion: body.engineVersion,
        DBInstanceClass: body.instanceClass,
        AllocatedStorage: body.storage,
        StorageType: body.storageType,
        MasterUsername: body.username,
        ManageMasterUserPassword: true,
        DBName: body.databaseName || undefined,
        DBSubnetGroupName: network.subnetGroup,
        VpcSecurityGroupIds: network.securityGroupIds,
        MultiAZ: body.multiAz,
        BackupRetentionPeriod: body.backupDays,
        DeletionProtection: body.deletionProtection,
        // The emulator's default is public.
        PubliclyAccessible: false,
      }),
    ),
  );
  return { id: body.id };
}

/** What AWS would refuse and the emulator doesn't is refused here. */
export async function modifyInstance(id: string, body: TModifyInstanceBody): Promise<void> {
  const { rds } = await getClients();
  const db = await findInstance(id);
  if (db.DBInstanceStatus !== "available") throw invalidState("Only an available database can be changed");
  if (db.DBClusterIdentifier && body.storage !== undefined) throw fieldError("storage", "The cluster manages its instances' storage");
  if (db.DBClusterIdentifier && body.deletionProtection !== undefined) throw fieldError("deletionProtection", "Deletion protection belongs to the cluster");
  const current = db.AllocatedStorage ?? 0;
  // The current size is allowed: it cancels a change that waits.
  if (body.storage !== undefined && body.storage !== current && body.storage * 10 < current * 11) {
    throw fieldError("storage", `Storage only grows, by at least 10%: ${Math.ceil((current * 11) / 10)} GiB or more`);
  }
  await explained(
    rds.send(
      new ModifyDBInstanceCommand({
        DBInstanceIdentifier: id,
        DBInstanceClass: body.instanceClass,
        AllocatedStorage: body.storage,
        DeletionProtection: body.deletionProtection,
        ApplyImmediately: body.applyNow,
      }),
    ),
  );
}

export async function runAction(id: string, action: TInstanceAction): Promise<void> {
  const { rds } = await getClients();
  const db = await findInstance(id);
  const input = { DBInstanceIdentifier: id };
  if (action === "start") {
    if (db.DBInstanceStatus !== "stopped") throw invalidState("Only a stopped database can be started");
    await rds.send(new StartDBInstanceCommand(input));
    return;
  }
  if (db.DBInstanceStatus !== "available") throw invalidState(`Only an available database can be ${action === "stop" ? "stopped" : "rebooted"}`);
  if (action === "reboot") {
    await rds.send(new RebootDBInstanceCommand(input));
    return;
  }
  if (db.DBClusterIdentifier) throw invalidState("A cluster's instances are stopped with their cluster");
  // The emulator stops both.
  if (db.ReadReplicaSourceDBInstanceIdentifier || db.ReadReplicaDBInstanceIdentifiers?.length) throw invalidState("A replica, or a database that has one, can't be stopped");
  await rds.send(new StopDBInstanceCommand(input));
}

/** Its managed password and automated backups go with it. Replicas become databases of their own. */
export async function deleteInstance(id: string, finalSnapshot: string | undefined): Promise<void> {
  const { rds } = await getClients();
  const db = await findInstance(id);
  if (db.DeletionProtection) throw new ApiError(409, "DELETION_PROTECTED", "The database has deletion protection. Turn it off first.");
  if (finalSnapshot && (db.DBClusterIdentifier || db.ReadReplicaSourceDBInstanceIdentifier)) {
    throw fieldError("finalSnapshot", "A replica or a cluster's instance is deleted without a final snapshot");
  }
  await explained(
    rds.send(
      new DeleteDBInstanceCommand({ DBInstanceIdentifier: id, SkipFinalSnapshot: !finalSnapshot, FinalDBSnapshotIdentifier: finalSnapshot, DeleteAutomatedBackups: true }),
    ),
  );
}
