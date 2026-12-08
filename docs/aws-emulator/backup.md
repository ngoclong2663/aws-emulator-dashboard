# AWS Backup in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Backup, in one minute
AWS Backup manages backups of many services in one place.

- A **backup vault** holds **recovery points** (backups), encrypted with a KMS key. **Vault Lock** makes it write-once: recovery points can't be deleted before their retention ends. In **governance mode** the lock can be removed; in **compliance mode** it becomes permanent after a cooling-off period.
- A **backup plan** has **rules** (a cron schedule, a start window, lifecycle to cold storage and deletion, copies to other vaults) and **selections** (resources by ARN or, better, by tag).
- A **backup job** copies a resource to a vault, as a **role** that `backup.amazonaws.com` assumes (`AWSBackupServiceRolePolicyForBackup`). A **restore job** creates a **new** resource from a recovery point (`AWSBackupServiceRolePolicyForRestores`). A **copy job** copies a recovery point to another vault, Region or account.

## 2. How the API works
REST JSON (`/backup-vaults/<name>`, `/backup/plans/`, `/backup-jobs/`, …), service name `backup`.

| Group | Operations |
|---|---|
| Vaults | `CreateBackupVault`, `DescribeBackupVault`, `ListBackupVaults`, `DeleteBackupVault`, `PutBackupVaultLockConfiguration`, `DeleteBackupVaultLockConfiguration`, `PutBackupVaultAccessPolicy` |
| Recovery points | `ListRecoveryPointsByBackupVault`, `DescribeRecoveryPoint`, `DeleteRecoveryPoint`, `GetRecoveryPointRestoreMetadata` |
| Jobs | `StartBackupJob`, `StartRestoreJob`, `StartCopyJob`, `Describe…Job`, `List…Jobs` |
| Plans | `CreateBackupPlan`, `GetBackupPlan`, `ListBackupPlans`, `DeleteBackupPlan`, `CreateBackupSelection`, `GetBackupSelection`, `ListBackupSelections` |
| Tags | `TagResource`, `UntagResource`, `ListTags` |

## 3. What AWS Emulator gives you
- **DynamoDB backups and restores are real**: a restore creates a table with the backed-up items.
- **The backup role's permissions are enforced**, with AWS's message.
- **Vault Lock and non-empty vaults are enforced.**

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_backup_vault`, `aws_backup_plan` (cron rule, lifecycle) and `aws_backup_selection` (by tag), with the role and both managed policies, apply in seconds and re-plan with **no changes** |
| **Backup role** | Without permissions, the job **fails**: "User: arn:aws:iam::000000000000:role/p26-backup is not authorized to perform: dynamodb:CreateBackup on resource: arn:aws:dynamodb:…:table/p26-orders because no identity-based policy allows the dynamodb:CreateBackup action". With `AWSBackupServiceRolePolicyForBackup` attached: `COMPLETED`. **The role's trust policy isn't checked** (a role trusting only Lambda worked) |
| **DynamoDB** | Backup and restore are real: after deleting an item, a restore to `targetTableName` created a new table with all the backed-up items. Restoring onto an existing name fails: "the restored table could not be created: … Table already exists: p26-orders". **Restores don't check the role**: a role with no policy, and one that doesn't exist, restored the table |
| **Other types** | S3 (versioned or not), EBS and EFS backups end `COMPLETED`, but **restores fail**: "this emulator performs no restore of a S3 recovery point, so no resource was created" (EBS the same). Every backup shows `BackupSizeInBytes` 0 |
| Errors | A missing resource: the job fails with "Requested resource not found: ResourceArn: … not found". A missing vault: "Backup vault nope not found" (`StartBackupJob`), `AccessDeniedException` "Insufficient privileges to perform this action." (`DescribeBackupVault`, as on AWS). A vault that exists: `AlreadyExistsException` "Backup vault with the same name already exists" |
| **Vault Lock** | With a lock, `DeleteRecoveryPoint`: `InvalidRequestException` "RecoveryPoint cannot be deleted or updated (Backup vault configured with Lock)". **Governance mode** (no `ChangeableForDays`) can be removed with `DeleteBackupVaultLockConfiguration`; with `ChangeableForDays` the vault shows its `LockDate` |
| Vaults | `DeleteBackupVault` on a vault with recovery points: "Backup vault p26-dr still holds 1 recovery point(s); a backup vault must be empty before it can be deleted". **An access policy that denies `backup:DeleteRecoveryPoint` isn't enforced**. Each vault gets a KMS key ARN |
| Copies | `StartCopyJob` to another vault: `COMPLETED`, and the recovery point appears there |
| **Plans** | Cron expressions are checked ("Cron expression is not valid: Invalid cron expression"), and lifecycle too ("DeleteAfterDays cannot be less than 90 days apart from MoveToColdStorageAfterDays"). **A plan may name a vault that doesn't exist.** **No job started** within a minute of a rule's scheduled time, with a selection by ARN |
| Not implemented | `ListProtectedResources`, `DescribeRegionSettings`: "operation … is scaffolded but not implemented in this emulator" |
| Tags | Vaults take tags (`ListTags`), but **the tagging API doesn't return vaults or plans** |

### Differences from AWS
1. **Only DynamoDB restores**; other types back up to empty recovery points.
2. Restores don't check their role, and backups don't check the role's trust policy.
3. Vault access policies aren't enforced; a plan may name a missing vault.
4. Plans don't start jobs on their schedule (none within a minute of it).

### Known gaps
- Not measured: continuous backup and point-in-time restore, cross-Region and cross-account copies, cold storage, legal holds, restore testing, Audit Manager frameworks, compliance-mode locks after their cooling-off period.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws backup create-backup-vault --backup-vault-name main
aws iam create-role --role-name backup-role --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"backup.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam attach-role-policy --role-name backup-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup
job=$(aws backup start-backup-job --backup-vault-name main \
  --resource-arn arn:aws:dynamodb:us-east-1:000000000000:table/orders \
  --iam-role-arn arn:aws:iam::000000000000:role/backup-role --query BackupJobId --output text)
aws backup describe-backup-job --backup-job-id "$job" --query '[State,StatusMessage,RecoveryPointArn]'
aws backup start-restore-job --recovery-point-arn <arn> --iam-role-arn arn:aws:iam::000000000000:role/backup-role \
  --metadata targetTableName=orders-restored
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_backup_vault" "main" {
  name          = "tf26"
  force_destroy = true
}
resource "aws_backup_plan" "daily" {
  name = "tf26-daily"
  rule {
    rule_name         = "daily"
    target_vault_name = aws_backup_vault.main.name
    schedule          = "cron(0 5 ? * * *)"
    start_window      = 60
    completion_window = 180
    lifecycle { delete_after = 35 }
  }
}
resource "aws_backup_selection" "tagged" {
  name         = "tagged"
  plan_id      = aws_backup_plan.daily.id
  iam_role_arn = aws_iam_role.backup.arn
  selection_tag {
    type  = "STRINGEQUALS"
    key   = "backup"
    value = "daily"
  }
}
```
Add `backup` (and `iam`, `dynamodb`) to the provider's `endpoints`.

## 5. In the console
- **AWS Backup** (epic 26): `/backup` lists the **jobs** of one kind (backup, restore or copy, picked at the top): state, resource (linked to its page), vault, message and time. It refreshes while a job runs. **Back up now** opens the backup dialog.
  - **A job's page** (`/backup/job?kind=&id=`): **Why did it fail?** (or **What happened?**), a verdict with checks for the role: it exists, it trusts `backup.amazonaws.com` (the emulator doesn't check trust, so a failing check here says AWS would refuse), it has `AWSBackupServiceRolePolicyForBackup` (or `…ForRestores` for a restore, which the emulator doesn't check either), and the error. A backup refused for a permission names the action ("Role course-backup may not call dynamodb:CreateBackup") and offers **Attach the policy**, then **Back up again**. A missing resource, a restore onto a table name that's taken, and a restore the emulator doesn't perform (S3, EBS, EFS) are explained; an S3, EBS or EFS backup that completes says the emulator kept no data.
  - **Protected resources** (`/backup/resources`): DynamoDB tables, S3 buckets, EBS volumes and EFS file systems, read from their own services (`ListProtectedResources` is NotImplemented), with their tags, whether the emulator can restore them, and **Back up now**.
  - **Backup vaults**: recovery points and Vault Lock state, **Create vault**. **A vault's page**: its recovery points (resource, type, status, retention) with **Restore** (DynamoDB only: a new table name and a role; the restore metadata is read from the recovery point), **Copy** (to another vault) and Delete; **Vault Lock** with **Lock vault** (minimum and maximum retention, compliance mode with its grace period) and **Remove lock** in governance mode; the access policy (kept, not enforced) and details. A locked vault's refusal to delete a recovery point, and a non-empty vault's refusal to be deleted, show as messages.
  - **Backup plans**: rules count and last run, **Create plan** (one rule: vault, cron schedule or none, windows, cold storage and deletion, checked for the 90-day gap). **A plan's page**: **What does it protect?** checks that each rule's vault exists (the emulator accepts a missing one), notes that the schedule never runs here, and says which resources each assignment picks now; the rules; **Resource assignments** with **Assign resources** (by tag, or resources by ARN) and Delete; Edit and Delete (the assignments go first).
  - Home counts vaults; *Resources by tag* would link a vault, but the emulator's tagging API returns none.
  - **Course:** unit 15's AWS Backup lesson has a Try it: a backup with a role that has no permissions fails and names `dynamodb:CreateBackup`; the policy is attached from the page; an item is deleted and the restore to a new table brings it back; a locked vault refuses to delete the recovery point.

## 6. Practical rules
1. Use the emulator to check your backup role, your plans and selections, and DynamoDB backup and restore.
2. Test restores of S3, EBS, EFS and RDS on AWS: the emulator restores only DynamoDB.
3. Check the restore role and vault access policies on AWS: the emulator doesn't enforce them.
4. Start backups on demand here; a plan's schedule doesn't start them.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [AWS Backup developer guide](https://docs.aws.amazon.com/aws-backup/latest/devguide/whatisbackup.html), [Vault Lock](https://docs.aws.amazon.com/aws-backup/latest/devguide/vault-lock.html), [managed policies](https://docs.aws.amazon.com/aws-backup/latest/devguide/security-iam-awsmanpol.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
