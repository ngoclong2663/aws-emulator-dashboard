import "server-only";

import {
  DescribeBackupJobCommand,
  DescribeCopyJobCommand,
  DescribeRestoreJobCommand,
  GetRecoveryPointRestoreMetadataCommand,
  ListBackupJobsCommand,
  ListCopyJobsCommand,
  ListRestoreJobsCommand,
  StartBackupJobCommand,
  StartCopyJobCommand,
  StartRestoreJobCommand,
  type BackupJob,
  type CopyJob,
  type RestoreJobsListMember,
} from "@aws-sdk/client-backup";
import { GetRoleCommand, ListAttachedRolePoliciesCommand } from "@aws-sdk/client-iam";

import { BACKUP_POLICY, nameOfArn, RESTORABLE, RESTORE_POLICY, typeOfArn } from "@/features/backup/lib/backup";
import type { TBackupJobBody, TCopyBody, TRestoreBody } from "@/features/backup/schemas/backup-schemas";
import type { TCheck, TJob, TJobKind, TJobSummary } from "@/features/backup/types";
import { accountId } from "@/server/cloudtrail/shared";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { backup, check, iso } from "./shared";
import { listVaults, pointsOf } from "./vaults";

/** A job's message without the emulator's debug dump of the underlying error. */
export function shortMessage(m: string | undefined): string | null {
  if (!m) return null;
  const head = m.split(" (ServiceError")[0];
  const exists = head.match(/Table already exists: [^\s:]+/);
  if (exists) return `The restored table could not be created: ${exists[0]}`;
  return head.length > 400 ? `${head.slice(0, 400)}…` : head;
}

const vaultOfArn = (arn: string | undefined) => (arn ? (arn.split(":backup-vault:")[1] ?? null) : null);

const backupJobOf = (j: BackupJob): TJobSummary => ({
  kind: "backup",
  id: j.BackupJobId ?? "",
  state: j.State ?? "",
  message: shortMessage(j.StatusMessage),
  resourceArn: j.ResourceArn ?? null,
  resourceType: j.ResourceType ?? (j.ResourceArn ? typeOfArn(j.ResourceArn) : null),
  resourceName: j.ResourceName || (j.ResourceArn ? nameOfArn(j.ResourceArn) : null),
  vault: j.BackupVaultName ?? vaultOfArn(j.BackupVaultArn),
  targetVault: null,
  recoveryPointArn: j.RecoveryPointArn ?? null,
  roleArn: j.IamRoleArn ?? null,
  created: iso(j.CreationDate),
  completed: iso(j.CompletionDate),
  bytes: j.BackupSizeInBytes ?? 0,
  createdResourceArn: null,
});

const restoreJobOf = (j: RestoreJobsListMember & { SourceResourceArn?: string; BackupVaultArn?: string }): TJobSummary => ({
  kind: "restore",
  id: j.RestoreJobId ?? "",
  state: j.Status ?? "",
  message: shortMessage(j.StatusMessage),
  resourceArn: j.SourceResourceArn ?? null,
  resourceType: j.ResourceType ?? null,
  resourceName: j.SourceResourceArn ? nameOfArn(j.SourceResourceArn) : null,
  vault: vaultOfArn(j.BackupVaultArn),
  targetVault: null,
  recoveryPointArn: j.RecoveryPointArn ?? null,
  roleArn: j.IamRoleArn ?? null,
  created: iso(j.CreationDate),
  completed: iso(j.CompletionDate),
  bytes: j.BackupSizeInBytes ?? 0,
  createdResourceArn: j.CreatedResourceArn ?? null,
});

const copyJobOf = (j: CopyJob): TJobSummary => ({
  kind: "copy",
  id: j.CopyJobId ?? "",
  state: j.State ?? "",
  message: shortMessage(j.StatusMessage),
  resourceArn: j.ResourceArn ?? null,
  resourceType: j.ResourceType ?? null,
  resourceName: j.ResourceName || (j.ResourceArn ? nameOfArn(j.ResourceArn) : null),
  vault: vaultOfArn(j.SourceBackupVaultArn),
  targetVault: vaultOfArn(j.DestinationBackupVaultArn),
  recoveryPointArn: j.DestinationRecoveryPointArn ?? j.SourceRecoveryPointArn ?? null,
  roleArn: j.IamRoleArn ?? null,
  created: iso(j.CreationDate),
  completed: iso(j.CompletionDate),
  bytes: j.BackupSizeInBytes ?? 0,
  createdResourceArn: null,
});

const newestFirst = (a: TJobSummary, b: TJobSummary) => (b.created ?? "").localeCompare(a.created ?? "");

export async function listJobs(kind: TJobKind): Promise<TJobSummary[]> {
  const { backup: client } = await getClients();
  const out: TJobSummary[] = [];
  let NextToken: string | undefined;
  do {
    if (kind === "backup") {
      const page = await backup(() => client.send(new ListBackupJobsCommand({ NextToken })));
      out.push(...(page.BackupJobs ?? []).map(backupJobOf));
      NextToken = page.NextToken;
    } else if (kind === "restore") {
      const page = await backup(() => client.send(new ListRestoreJobsCommand({ NextToken })));
      out.push(...(page.RestoreJobs ?? []).map(restoreJobOf));
      NextToken = page.NextToken;
    } else {
      const page = await backup(() => client.send(new ListCopyJobsCommand({ NextToken })));
      out.push(...(page.CopyJobs ?? []).map(copyJobOf));
      NextToken = page.NextToken;
    }
  } while (NextToken && out.length < 1000);
  return out.sort(newestFirst);
}

/** What the job's role has: whether it exists, trusts AWS Backup, and which managed policies it carries. */
async function roleChecks(roleArn: string | null, policy: string, enforced: boolean): Promise<{ checks: TCheck[]; name: string; hasPolicy: boolean; exists: boolean }> {
  const checks: TCheck[] = [];
  const name = roleArn?.split("/").pop() ?? "";
  if (!roleArn) return { checks, name, hasPolicy: false, exists: false };
  const { iam } = await getClients();
  const role = (await iam.send(new GetRoleCommand({ RoleName: name })).catch(() => null))?.Role;
  if (!role) {
    checks.push(check("Role", enforced ? "fail" : "info", `Role ${name} doesn't exist.${enforced ? "" : " The emulator doesn't check a restore's role; AWS would refuse the job."}`));
    return { checks, name, hasPolicy: false, exists: false };
  }
  const trust = decodeURIComponent(role.AssumeRolePolicyDocument ?? "");
  checks.push(
    trust.includes("backup.amazonaws.com")
      ? check("Trust", "pass", `Role ${name} trusts backup.amazonaws.com.`)
      : check("Trust", "fail", `Role ${name} doesn't trust backup.amazonaws.com. The emulator doesn't check trust; on AWS the job would fail. Add backup.amazonaws.com to its trust policy.`),
  );
  const attached = (await iam.send(new ListAttachedRolePoliciesCommand({ RoleName: name })).catch(() => null))?.AttachedPolicies ?? [];
  const hasPolicy = attached.some((p) => p.PolicyName === policy);
  checks.push(
    hasPolicy
      ? check("Permissions", "pass", `Role ${name} has ${policy}.`)
      : check(
          "Permissions",
          enforced ? "fail" : "info",
          `Role ${name} doesn't have ${policy}${attached.length ? ` (it has ${attached.map((p) => p.PolicyName).join(", ")})` : ""}.${enforced ? "" : " The emulator doesn't check a restore's permissions; AWS does."}`,
        ),
  );
  return { checks, name, hasPolicy, exists: true };
}

function explainBackup(j: TJobSummary, role: Awaited<ReturnType<typeof roleChecks>>): { verdict: string; checks: TCheck[] } {
  const checks = [...role.checks];
  const type = j.resourceType ?? "";
  if (j.state === "COMPLETED") {
    if (RESTORABLE.includes(type)) {
      checks.push(check("Recovery point", "pass", `Saved in ${j.vault}: it can be restored to a new table.`));
      return { verdict: `Backed up ${j.resourceName} to ${j.vault}.`, checks };
    }
    checks.push(check("Emulator", "info", `The emulator records a ${type} backup but stores no data (0 bytes) and can't restore it. AWS would.`));
    return { verdict: `Completed, but the emulator keeps no data for ${type} backups: only DynamoDB backups can be restored here.`, checks };
  }
  const message = j.message ?? "";
  const denied = message.match(/is not authorized to perform: ([a-z0-9-]+:[A-Za-z0-9]+)/);
  if (denied) {
    checks.push(check("Error", "fail", message));
    return { verdict: `Role ${role.name} may not call ${denied[1]}. Attach ${BACKUP_POLICY} to it, then back up again.`, checks };
  }
  if (/Requested resource not found|not found/i.test(message)) {
    checks.push(check("Resource", "fail", message));
    return { verdict: `${j.resourceName ?? "The resource"} doesn't exist: there was nothing to back up. Check the ARN.`, checks };
  }
  if (j.state === "FAILED" || j.state === "ABORTED" || j.state === "EXPIRED") {
    checks.push(check("Error", "fail", message || j.state));
    return { verdict: `Failed: ${message || j.state}.`, checks };
  }
  return { verdict: "Running: choose Refresh in a moment.", checks };
}

function explainRestore(j: TJobSummary, role: Awaited<ReturnType<typeof roleChecks>>): { verdict: string; checks: TCheck[] } {
  const checks = [...role.checks];
  const message = j.message ?? "";
  const created = j.createdResourceArn ? nameOfArn(j.createdResourceArn) : null;
  if (j.state === "COMPLETED") {
    checks.push(check("Restored", "pass", `New table ${created}, with the items the backup held.`));
    return { verdict: `Restored ${j.resourceName} to a new table, ${created}.`, checks };
  }
  if (/performs no restore/i.test(message)) {
    checks.push(check("Emulator", "fail", message));
    return { verdict: `The emulator restores only DynamoDB recovery points; AWS would restore this ${j.resourceType ?? ""} one. Test the restore on AWS.`, checks };
  }
  if (/already exists/i.test(message)) {
    checks.push(check("Table", "fail", message));
    return { verdict: "A table with the target name already exists: a restore always makes a new table. Pick a name that isn't taken.", checks };
  }
  if (j.state === "FAILED" || j.state === "ABORTED") {
    checks.push(check("Error", "fail", message || j.state));
    return { verdict: `Failed: ${message || j.state}.`, checks };
  }
  return { verdict: "Running: choose Refresh in a moment.", checks };
}

export async function getJob(kind: TJobKind, id: string): Promise<TJob> {
  const { backup: client } = await getClients();
  if (kind === "backup") {
    const j = backupJobOf(await backup(() => client.send(new DescribeBackupJobCommand({ BackupJobId: id }))));
    return { ...j, ...explainBackup(j, await roleChecks(j.roleArn, BACKUP_POLICY, true)) };
  }
  if (kind === "restore") {
    const j = restoreJobOf(await backup(() => client.send(new DescribeRestoreJobCommand({ RestoreJobId: id }))));
    return { ...j, ...explainRestore(j, await roleChecks(j.roleArn, RESTORE_POLICY, false)) };
  }
  const c = (await backup(() => client.send(new DescribeCopyJobCommand({ CopyJobId: id })))).CopyJob ?? {};
  const j = copyJobOf(c);
  const role = await roleChecks(j.roleArn, BACKUP_POLICY, true);
  const verdict =
    j.state === "COMPLETED"
      ? `Copied the recovery point from ${j.vault} to ${j.targetVault}.`
      : j.state === "FAILED"
        ? `Failed: ${j.message ?? "the copy failed"}.`
        : "Running: choose Refresh in a moment.";
  return { ...j, verdict, checks: [...role.checks, ...(j.state === "FAILED" && j.message ? [check("Error", "fail", j.message)] : [])] };
}

export async function startBackup(b: TBackupJobBody): Promise<{ id: string; kind: TJobKind }> {
  const { backup: client } = await getClients();
  const r = await backup(() => client.send(new StartBackupJobCommand({ BackupVaultName: b.vault, ResourceArn: b.resourceArn, IamRoleArn: b.roleArn })));
  return { id: r.BackupJobId ?? "", kind: "backup" };
}

/** Restores a DynamoDB recovery point to a new table, with the metadata the backup recorded. */
export async function startRestore(b: TRestoreBody): Promise<{ id: string; kind: TJobKind }> {
  const { backup: client } = await getClients();
  const vault = await vaultOfPoint(b.recoveryPointArn);
  if (!vault) throw new ApiError(404, "RECOVERY_POINT_NOT_FOUND", "The recovery point does not exist");
  const meta = await backup(() => client.send(new GetRecoveryPointRestoreMetadataCommand({ BackupVaultName: vault, RecoveryPointArn: b.recoveryPointArn })));
  const r = await backup(() =>
    client.send(
      new StartRestoreJobCommand({
        RecoveryPointArn: b.recoveryPointArn,
        IamRoleArn: b.roleArn,
        ResourceType: meta.ResourceType,
        Metadata: { ...(meta.RestoreMetadata ?? {}), targetTableName: b.tableName },
      }),
    ),
  );
  return { id: r.RestoreJobId ?? "", kind: "restore" };
}

export async function startCopy(b: TCopyBody): Promise<{ id: string; kind: TJobKind }> {
  const { backup: client } = await getClients();
  const region = (await client.config.region()) || "us-east-1";
  const account = await accountId();
  const r = await backup(() =>
    client.send(
      new StartCopyJobCommand({
        RecoveryPointArn: b.recoveryPointArn,
        SourceBackupVaultName: b.sourceVault,
        DestinationBackupVaultArn: `arn:aws:backup:${region}:${account}:backup-vault:${b.targetVault}`,
        IamRoleArn: b.roleArn,
      }),
    ),
  );
  return { id: r.CopyJobId ?? "", kind: "copy" };
}

/** The vault that holds a recovery point. */
async function vaultOfPoint(arn: string): Promise<string | null> {
  for (const v of await listVaults()) {
    if (!v.recoveryPoints) continue;
    if ((await pointsOf(v.name)).some((p) => p.arn === arn)) return v.name;
  }
  return null;
}
