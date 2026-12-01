import "server-only";

import { CreateDBSnapshotCommand, DeleteDBSnapshotCommand, DescribeDBSnapshotsCommand, RestoreDBInstanceFromDBSnapshotCommand, type DBSnapshot } from "@aws-sdk/client-rds";

import type { TCreateSnapshotBody, TRestoreSnapshotBody } from "@/features/rds/schemas/rds-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { explained, fieldError, invalidState } from "./errors";
import { findInstance } from "./instance-writes";
import { networkOf } from "./network";

async function findSnapshot(id: string): Promise<DBSnapshot> {
  const { rds } = await getClients();
  const found = (await rds.send(new DescribeDBSnapshotsCommand({ DBSnapshotIdentifier: id }))).DBSnapshots?.[0];
  if (!found) throw new ApiError(404, "SNAPSHOT_NOT_FOUND", "The snapshot does not exist");
  return found;
}

export async function createSnapshot({ databaseId, id }: TCreateSnapshotBody): Promise<{ id: string }> {
  const { rds } = await getClients();
  // The emulator takes one of a cluster's instance. AWS refuses.
  if ((await findInstance(databaseId)).DBClusterIdentifier) throw fieldError("databaseId", "A cluster's instances have no snapshots of their own");
  await explained(rds.send(new CreateDBSnapshotCommand({ DBInstanceIdentifier: databaseId, DBSnapshotIdentifier: id })));
  return { id };
}

export async function deleteSnapshot(id: string): Promise<void> {
  const { rds } = await getClients();
  // The emulator deletes automated ones too. AWS refuses.
  if ((await findSnapshot(id)).SnapshotType !== "manual") throw invalidState("Automated snapshots are deleted with their database");
  await rds.send(new DeleteDBSnapshotCommand({ DBSnapshotIdentifier: id }));
}

/** Into a new database, with a managed password of its own: the source's doesn't work there (measured). */
export async function restoreSnapshot(body: TRestoreSnapshotBody): Promise<{ id: string }> {
  const { rds } = await getClients();
  if ((await findSnapshot(body.snapshotId)).Status !== "available") throw invalidState("The snapshot isn't ready yet");
  const network = await networkOf(body);
  await explained(
    rds.send(
      new RestoreDBInstanceFromDBSnapshotCommand({
        DBSnapshotIdentifier: body.snapshotId,
        DBInstanceIdentifier: body.id,
        DBInstanceClass: body.instanceClass,
        DBSubnetGroupName: network.subnetGroup,
        VpcSecurityGroupIds: network.securityGroupIds,
        DeletionProtection: body.deletionProtection,
        ManageMasterUserPassword: true,
        PubliclyAccessible: false,
      }),
    ),
  );
  return { id: body.id };
}
