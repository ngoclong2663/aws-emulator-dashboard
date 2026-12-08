import "server-only";

import {
  CreateBackupVaultCommand,
  DeleteBackupVaultCommand,
  DeleteBackupVaultLockConfigurationCommand,
  DeleteRecoveryPointCommand,
  DescribeBackupVaultCommand,
  GetBackupVaultAccessPolicyCommand,
  ListBackupVaultsCommand,
  ListRecoveryPointsByBackupVaultCommand,
  PutBackupVaultLockConfigurationCommand,
  type DescribeBackupVaultOutput,
  type RecoveryPointByBackupVault,
} from "@aws-sdk/client-backup";

import { nameOfArn, RESTORABLE } from "@/features/backup/lib/backup";
import type { TLockBody } from "@/features/backup/schemas/backup-schemas";
import type { TRecoveryPoint, TVault, TVaultDetail } from "@/features/backup/types";
import { getClients } from "@/server/emulator/clients";

import { backup, iso } from "./shared";

const vaultOf = (v: DescribeBackupVaultOutput): TVault => ({
  name: v.BackupVaultName ?? "",
  arn: v.BackupVaultArn ?? "",
  created: iso(v.CreationDate),
  recoveryPoints: v.NumberOfRecoveryPoints ?? 0,
  encryptionKey: v.EncryptionKeyArn ?? null,
  locked: v.Locked ?? false,
  lock: v.Locked || v.MinRetentionDays !== undefined ? { minDays: v.MinRetentionDays ?? null, maxDays: v.MaxRetentionDays ?? null, lockDate: iso(v.LockDate) } : null,
});

export const pointOf = (p: RecoveryPointByBackupVault): TRecoveryPoint => ({
  arn: p.RecoveryPointArn ?? "",
  vault: p.BackupVaultName ?? "",
  resourceArn: p.ResourceArn ?? "",
  resourceType: p.ResourceType ?? "",
  resourceName: p.ResourceName || nameOfArn(p.ResourceArn ?? ""),
  status: p.Status ?? "",
  created: iso(p.CreationDate),
  completed: iso(p.CompletionDate),
  bytes: p.BackupSizeInBytes ?? 0,
  coldAfterDays: p.Lifecycle?.MoveToColdStorageAfterDays ?? null,
  deleteAfterDays: p.Lifecycle?.DeleteAfterDays ?? null,
  restorable: RESTORABLE.includes(p.ResourceType ?? ""),
});

export async function listVaults(): Promise<TVault[]> {
  const { backup: client } = await getClients();
  const out: TVault[] = [];
  let NextToken: string | undefined;
  do {
    const page = await backup(() => client.send(new ListBackupVaultsCommand({ NextToken })));
    out.push(...(page.BackupVaultList ?? []).map((v) => vaultOf(v)));
    NextToken = page.NextToken;
  } while (NextToken);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function pointsOf(vault: string): Promise<TRecoveryPoint[]> {
  const { backup: client } = await getClients();
  const out: TRecoveryPoint[] = [];
  let NextToken: string | undefined;
  do {
    const page = await backup(() => client.send(new ListRecoveryPointsByBackupVaultCommand({ BackupVaultName: vault, NextToken })));
    out.push(...(page.RecoveryPoints ?? []).map(pointOf));
    NextToken = page.NextToken;
  } while (NextToken);
  return out.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
}

export async function getVault(name: string): Promise<TVaultDetail> {
  const { backup: client } = await getClients();
  const v = await backup(() => client.send(new DescribeBackupVaultCommand({ BackupVaultName: name })));
  const points = await pointsOf(name);
  // A vault with no policy answers ResourceNotFound.
  const policy = (await client.send(new GetBackupVaultAccessPolicyCommand({ BackupVaultName: name })).catch(() => null))?.Policy ?? null;
  return { ...vaultOf(v), points, policy: policy ? JSON.stringify(JSON.parse(policy), null, 2) : null };
}

export async function putVault(name: string): Promise<{ name: string }> {
  const { backup: client } = await getClients();
  await backup(() => client.send(new CreateBackupVaultCommand({ BackupVaultName: name })));
  return { name };
}

export async function deleteVault(name: string): Promise<void> {
  const { backup: client } = await getClients();
  await backup(() => client.send(new DeleteBackupVaultCommand({ BackupVaultName: name })));
}

/** Sets Vault Lock, or removes it while it is in governance mode. */
export async function lockVault(b: TLockBody): Promise<{ name: string }> {
  const { backup: client } = await getClients();
  if (b.remove) {
    await backup(() => client.send(new DeleteBackupVaultLockConfigurationCommand({ BackupVaultName: b.name })));
  } else {
    await backup(() =>
      client.send(
        new PutBackupVaultLockConfigurationCommand({
          BackupVaultName: b.name,
          MinRetentionDays: b.minDays,
          MaxRetentionDays: b.maxDays || undefined,
          ChangeableForDays: b.changeableDays || undefined,
        }),
      ),
    );
  }
  return { name: b.name };
}

export async function deleteRecoveryPoint(vault: string, arn: string): Promise<void> {
  const { backup: client } = await getClients();
  await backup(() => client.send(new DeleteRecoveryPointCommand({ BackupVaultName: vault, RecoveryPointArn: arn })));
}
