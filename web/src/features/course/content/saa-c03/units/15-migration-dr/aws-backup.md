Each service has its own backups: EBS snapshots, RDS automated backups, DynamoDB point-in-time recovery. **AWS Backup** manages them in one place, with one set of policies, across services, accounts and Regions.

## How it works

- A **backup plan** has **rules**: how often to back up (for example daily at 03:00, or continuously), when to move backups to cold storage, how long to keep them, and where to copy them.
- **Resource assignments** say what a plan protects, best by **tag** (`backup=daily`) so new resources are protected as soon as they're tagged.
- Backups (**recovery points**) are kept in a **backup vault**, encrypted with a KMS key.
- **Restores** usually create a new resource from a recovery point (a new volume, a new database instance).

## What it protects

AWS services: EC2 instances, EBS volumes, S3, RDS (all engines) and Aurora, DynamoDB, EFS, all four FSx file systems, DocumentDB, Neptune, Redshift, Timestream, Storage Gateway volumes, CloudFormation stacks, EKS clusters and SAP HANA on EC2. Outside AWS, through a Backup gateway, it protects **VMware virtual machines** on-premises or in VMware Cloud on AWS.

Not every feature works for every resource type: continuous backup with point-in-time restore, cross-Region copy and cross-account copy are listed per type in the documentation.

## Features the exam asks about

| Feature | What it gives |
|---|---|
| **Cross-Region copy** | A rule copies each backup to a vault in another Region: the core of backup-and-restore DR |
| **Cross-account copy** | Copies to a vault in another account of the organization, so that a compromised production account can't delete the copies |
| **Organizations backup policies** | The management account applies backup plans to every account in the organization, centrally |
| **Continuous backup** | Point-in-time restore to any moment within the retention window, for supported types such as RDS, Aurora and S3 |
| **Lifecycle to cold storage** | Older backups move to cheaper storage, for supported types |
| **Backup Vault Lock** | Write-once, read-many (WORM) protection for a vault (below) |
| **Logically air-gapped vault** | A vault whose backups are stored in an account owned by the AWS Backup service, always locked in compliance mode, and shareable with other accounts (through RAM) for recovery |
| **Restore testing** | Restores recovery points on a schedule and checks the result, to prove the RTO |
| **Backup Audit Manager** | Reports whether backups meet your policies (frequency, retention, encryption), for audits |

## Vault Lock

**Backup Vault Lock** stops anyone from deleting backups before their retention ends, or shortening it.

| Mode | Who can remove the lock |
|---|---|
| **Governance** | Users with the right IAM permissions |
| **Compliance** | **Nobody**, not even the root user, once a grace time (at least 72 hours) has passed: the vault and its lock become immutable |

Vault Lock has been assessed for use under regulations such as SEC 17a-4, CFTC and FINRA. Use it when a requirement says backups must be immutable for a set period, even against administrators or an attacker with stolen credentials. Mind the cost: backups in a compliance-locked vault can't be removed early.

It's the AWS Backup counterpart of S3 Object Lock (unit 8).

```tryit
{
  "title": "Back up a table, lose an item, get it back",
  "href": "/backup",
  "steps": [
    {
      "text": "Make a table with three orders, and a role that AWS Backup may assume but that has no permissions yet:",
      "code": "aws dynamodb create-table --table-name course-orders --billing-mode PAY_PER_REQUEST \\\n  --attribute-definitions AttributeName=id,AttributeType=S --key-schema AttributeName=id,KeyType=HASH > /dev/null\naws dynamodb wait table-exists --table-name course-orders\nfor i in 1 2 3; do aws dynamodb put-item --table-name course-orders --item \"{\\\"id\\\":{\\\"S\\\":\\\"o$i\\\"}}\"; done\naws iam create-role --role-name course-backup --assume-role-policy-document \\\n  '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"backup.amazonaws.com\"},\"Action\":\"sts:AssumeRole\"}]}' > /dev/null"
    },
    "Open **AWS Backup**, then **Backup vaults**, and choose **Create vault**. Name it `course-vault`. A vault holds recovery points, encrypted with a KMS key.",
    "Open **Protected resources** and choose **Back up now** on `course-orders`. Pick the vault `course-vault` and the role `course-backup`, and start the backup. The job's page opens, and the job fails: **Why did it fail?** says the role may not call `dynamodb:CreateBackup`, because it doesn't have `AWSBackupServiceRolePolicyForBackup`. AWS Backup does the work as the role you give it.",
    "Press **Attach the policy**, then **Back up again**. This time the job completes, and the recovery point is in `course-vault`.",
    {
      "text": "Lose an order:",
      "code": "aws dynamodb delete-item --table-name course-orders --key '{\"id\":{\"S\":\"o2\"}}'"
    },
    "Open `course-vault` and choose **Restore** on the recovery point of `course-orders`. Keep the name `course-orders-restored`, pick the role `course-backup`, and restore. A restore always makes a new table; the original isn't touched. The job's page notes that on AWS the role also needs `AWSBackupServiceRolePolicyForRestores`, which the emulator doesn't check.",
    {
      "text": "The new table has all three orders, `o2` included:",
      "code": "aws dynamodb scan --table-name course-orders-restored --query 'Items[].id.S'"
    },
    "Restore the same recovery point to `course-orders-restored` again: the job fails, and its page says why. The name is taken, and a restore never overwrites a table.",
    "Back in `course-vault`, choose **Lock vault** under **Vault Lock** and keep a minimum retention of 1 day, in governance mode. Then **Delete** the recovery point: AWS Backup refuses, because the vault is locked and the recovery point is younger than a day. In compliance mode, after the grace period, nobody could remove the lock, not even the root user.",
    "Press **Remove lock** (only governance mode allows it), delete the recovery point, then delete the vault with **Delete** at the top of its page.",
    {
      "text": "Delete the tables and the role:",
      "code": "aws dynamodb delete-table --table-name course-orders > /dev/null\naws dynamodb delete-table --table-name course-orders-restored > /dev/null\naws iam detach-role-policy --role-name course-backup \\\n  --policy-arn arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup\naws iam delete-role --role-name course-backup"
    }
  ],
  "note": "The emulator backs up and restores DynamoDB tables for real and checks the backup role's permissions, but not its trust policy or a restore's role. S3, EBS and EFS backups complete with 0 bytes and can't be restored here. A backup plan's schedule never starts a job in the emulator: its page shows which resources the plan's tags pick, but back up on demand to make recovery points."
}
```

## Choosing

| Requirement | Choose |
|---|---|
| Back up many services with one policy, centrally | AWS Backup plan, assigned by tag |
| The same backup policy in every account of the organization | Organizations backup policies |
| Backups survive the loss of a Region | Backup plan rule with cross-Region copy |
| Backups survive a compromised account | Cross-account copy, or a logically air-gapped vault |
| Nobody may delete backups for 7 years, not even the root user | Vault Lock in compliance mode |
| Restore a database to any second in the last 2 weeks | Continuous backup (or the service's own point-in-time recovery) |
| Prove to auditors that backups follow the policy | Backup Audit Manager |
| Back up on-premises VMware VMs to AWS | AWS Backup with a Backup gateway |

**Trap:** a script on an EC2 instance that calls snapshot APIs on a schedule works, but "LEAST operational overhead" for scheduled backups across services is AWS Backup (or Data Lifecycle Manager, for EBS snapshots and AMIs only).
