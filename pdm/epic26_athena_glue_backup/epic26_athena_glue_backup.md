# Epic 26: Athena, Glue Data Catalog and AWS Backup pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-08) |
| **Goal** | A developer or learner can query files in S3 with SQL, see what each query scanned and what it would cost on AWS, and find out why a query failed; see the Glue Data Catalog's databases, tables and partitions; back up and restore a DynamoDB table with AWS Backup, and find out why a backup or restore failed |
| **Depends on** | Epic 1 (S3: the lake's files, query results), Epic 2 (DynamoDB: what Backup restores), Epic 3 (IAM: the backup role), Epic 12 (navigation), Epic 18 (units 14 and 15 of the course) |
| **Background** | The probe below (scratchpad `probe26/`, emulator 1.0.635); new `docs/aws-emulator/athena.md`, `docs/aws-emulator/glue.md` and `docs/aws-emulator/backup.md` (M0) |

## Why
Units 14 (analytics) and 15 (migration and DR) are the only teaching units of the course with **no Try it**. Each has a lesson on exactly these services: `data-lakes.md` (Glue, Athena, partitioning, Parquet) and `aws-backup.md` (plans, vaults, Vault Lock, restores). No service of either has a page.

Today's probe shows the parts the exam asks about are **faithful in the emulator**, so they pass the rule from epic 12:
- **Athena runs SQL over files in S3 and gives the right rows**: `CREATE EXTERNAL TABLE` over CSV (with a header), gzipped CSV and JSON; `WHERE`, `ORDER BY`, `GROUP BY` with `count`, `sum`, `avg`; joins; views; `INSERT INTO`; `SHOW TABLES`. A 2.4 MB CSV of 200,000 rows grouped correctly.
- **Its cost model is real**: bytes scanned follow the file format, compression, columns and partitions, as on AWS. On the same 10,000 rows:

  | Data | Query | Bytes scanned |
  |---|---|---|
  | CSV | `sum(amount)` | 108,101 |
  | Gzipped CSV | `sum(amount)` | 38,200 |
  | Parquet (CTAS) | every column | 50,542 |
  | Parquet | `sum(amount)` (one column) | 9,014 |
  | Parquet, partitioned by region | `sum(amount) WHERE region='eu'` | 3,232 |

- **`CREATE TABLE AS SELECT` writes real Parquet files**, partitioned into `region=eu/` folders when asked, and registers the table and its partitions.
- **`MSCK REPAIR TABLE` loads partitions** from `dt=…` folders into the catalog, and a partition filter scans only that partition (51 of 153 bytes).
- **Errors read like Athena's**: `TABLE_NOT_FOUND: line 1:15: Table 'awsdatacatalog.lake.nope' does not exist`, `COLUMN_NOT_FOUND: line 1:8: Column 'nope' cannot be resolved`, and "No output location provided…" when neither the query nor the workgroup names one.
- **The Glue Data Catalog is shared**: tables made with Athena DDL are Glue tables (with SerDe, location, partitions), and a table made with Glue's `CreateTable` is queryable in Athena.
- **AWS Backup backs up and restores DynamoDB for real**: a restore created a new table with the rows the backup held (including one deleted afterwards). **The backup role's permissions are enforced**: without them the job fails with "User: …role/p26-backup is not authorized to perform: dynamodb:CreateBackup on resource: …"; with `AWSBackupServiceRolePolicyForBackup` it completes.
- **Vault Lock is enforced** ("RecoveryPoint cannot be deleted or updated (Backup vault configured with Lock)"); a vault with recovery points can't be deleted; copy jobs to another vault work; plans check their cron expressions and lifecycle (cold storage at least 90 days before deletion).

"Why did this query fail?", "why did it scan so much?" and "why did my backup fail?" each need several API calls and some knowledge to answer. Pages that put them together are what the CLI can't give.

The probe also found where the emulator differs from AWS, and the pages must say so:
- **Athena's engine is SQLite underneath**: `EXPLAIN` prints SQLite opcodes; `ALTER TABLE … ADD PARTITION` fails with a SQLite syntax error ("near "(": syntax error … at offset 38"). Syntax errors are refused by `StartQueryExecution` (`InvalidRequestException` with Trino's "mismatched input" message) instead of giving a failed query.
- **A partitioned table returns every partition's rows before `MSCK REPAIR TABLE`**; AWS returns none until the partitions are in the catalog. The exam trap "new partitions don't show up" can't be shown here.
- **A query keeps at most 10,000 result rows**: a CTAS over more rows fails ("the result set exceeded the 10000 rows this emulator retains for one query").
- **Each query writes one or two objects to the output bucket** (`<id>.csv` and `.metadata`, or `<id>.txt`), and a bucket holds at most 1,000 objects here: about 500 queries per output bucket.
- **Glue crawlers and jobs do nothing**: a crawler "SUCCEEDED" with 0 tables created; a Python shell or Spark job fails with "Script file doesn't exist" although the script is there. A crawler whose role doesn't trust Glue is refused, as on AWS.
- **AWS Backup restores only DynamoDB**: S3, EBS and EFS backups "complete" with 0 bytes, and their restores fail with "this emulator performs no restore of a S3 recovery point, so no resource was created". Every backup shows 0 bytes.
- **Restores don't check the role** (a role with no policy, or one that doesn't exist, restored the table), **trust policies aren't checked** for backups, a **vault access policy that denies `DeleteRecoveryPoint` isn't enforced**, and a plan may name a vault that doesn't exist. `ListProtectedResources` and `DescribeRegionSettings` are NotImplemented.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The docs** | **Yes, first** | `athena.md`, `glue.md` and `backup.md` with the facts below, the differences from AWS, Terraform (`aws_athena_workgroup`, `aws_athena_database`, `aws_glue_catalog_database`, `aws_glue_catalog_table`, `aws_backup_vault`, `aws_backup_plan`, `aws_backup_selection`), and the practical rules |
| **M1: See** | **Yes** | **Athena query editor**: the catalog's databases and tables on the side (columns, partition keys), an SQL editor with a database and workgroup, results as a table (with paging), **query history** with state, bytes scanned, time and SQL; saved queries; workgroups with their output location and limits. **Glue Data Catalog**: databases, tables (format, SerDe, location, columns, partition keys, partitions, the files under the location with their sizes). **Backup**: vaults with their recovery points and lock; plans with their rules and selections; jobs (backup, restore, copy) with their state |
| **M2: Explain** | **Yes** | **A query's verdict**: why it failed (the table or column that's missing, with the tables and columns that exist; no output location; a statement the emulator's engine can't run); what it scanned and **what it would cost on AWS** ($5 per TB, 10 MB minimum); **how to scan less**, read from the table: its format and compression, whether a partition filter was used, which columns Parquet would skip. **A backup or restore's verdict**: the action the role lacks (with the managed policy that has it), a missing resource or vault, a restore the emulator doesn't perform, a table name already taken. **A plan's selections**: which resources match its tags now |
| **M3: Change state** | **Yes** | **Athena:** run and stop queries, save queries, create and delete workgroups (output location, scan limit), **Load partitions** (`MSCK REPAIR TABLE`) on a partitioned table, delete old results from the output bucket. **Glue:** create and delete databases, delete tables. **Backup:** create and delete vaults, lock a vault, start a backup of a DynamoDB table, S3 bucket, EBS volume or EFS file system, restore a DynamoDB recovery point to a new table, copy to another vault, create plans with rules and tag-based selections |
| **M4: The course** | **Yes** | Try its in `data-lakes.md` and `aws-backup.md`, below |
| "Create a table from files" (the console reads a CSV or JSON file's first lines and writes the `CREATE EXTERNAL TABLE`, with `dt=` folders as partitions) | **Maybe, M3** | Stands in for the crawler, which does nothing here; decide after M1 |
| Glue crawlers, ETL jobs, workflows, Lake Formation permissions, Athena Spark notebooks, federated queries | **No** | Crawlers and jobs do nothing in the emulator; the others weren't measured and are minor on the exam |
| Backup Audit Manager, restore testing, legal holds, Organizations backup policies | **No** | Not measured or not implemented; the lesson covers them |

**M4's Try its:**
1. **Make a query scan 30 times less** (`data-lakes.md`):
   - Upload a CSV of sales (10,000 rows, made with a one-line script) to S3 and create a table over it in the query editor. `SELECT region, sum(amount) … GROUP BY region`: the right totals, about 108 KB scanned; the page says CSV is read whole.
   - Query `sales` in the wrong database: TABLE_NOT_FOUND, and the page names the database that has it.
   - `CREATE TABLE … WITH (format='PARQUET', partitioned_by=ARRAY['region']) AS SELECT …`: Parquet files appear under `region=…/` folders. The same total for one region scans about 3 KB.
2. **Back up a table, lose a row, get it back** (`aws-backup.md`):
   - Make a table with three orders, a vault and a role for Backup with no permissions. Start a backup: it fails, and the page names `dynamodb:CreateBackup` and the managed policy that grants it.
   - Attach `AWSBackupServiceRolePolicyForBackup`, back up again: a recovery point. Delete an order, restore the recovery point to a new table: the order is there.
   - Lock the vault, try to delete the recovery point: refused.

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-08)
| Fact | Design impact |
|---|---|
| Workgroup `primary` exists, engine version 3, no output location. A query with no output location: `InvalidRequestException` "No output location provided. You did not provide an output location for your query results…" | The editor needs an output location: the workgroup's, or one picked in the editor; M2 explains the refusal |
| CSV (`skip.header.line.count`), gzipped CSV and JSON (`org.openx.data.jsonserde.JsonSerDe`) tables give the right rows; joins, views, `INSERT INTO`, `SHOW TABLES` work; `DataScannedInBytes` is the bytes read (a CSV's size; Parquet's columns) | M1 shows bytes scanned; M2 computes the AWS cost and how to cut it |
| Results: `GetQueryResults` pages with `NextToken`; result files `<id>.csv` + `.metadata` (DDL: `<id>.txt`) in the output location | M1 pages results; M3 cleans old results |
| `TABLE_NOT_FOUND` and `COLUMN_NOT_FOUND` are failed queries with `AthenaError.ErrorCategory` 2 (user); syntax errors are refused at `StartQueryExecution` | M2 reads both paths |
| `MSCK REPAIR TABLE` adds `dt=` partitions (`GetPartitions`); `ALTER TABLE ADD PARTITION` fails (SQLite syntax error); a partitioned table returns all rows before MSCK | M3's "Load partitions" runs MSCK; M2 and the doc say what differs |
| CTAS with `format='PARQUET'` and `partitioned_by` writes `.parquet` files under `<location>/region=<v>/` and registers the table and partitions; at most 10,000 result rows per query | The Try it stays at 10,000 rows; M2 explains the limit when hit |
| `StopQueryExecution`: CANCELLED "Query cancelled by user"; named queries; `BytesScannedCutoffPerQuery` below 10 MB refused ("valid min value: 10000000"); `EnforceWorkGroupConfiguration` uses the workgroup's output location | M3 workgroups |
| Glue: `CreateDatabase`, `CreateTable` (queryable in Athena), `GetTables`, `GetPartitions`, `GetTableVersions`; crawlers succeed with 0 tables; jobs fail "Script file doesn't exist"; a crawler role that doesn't trust Glue: "Service is unable to assume provided role. Please verify role's TrustPolicy" | Catalog pages only; crawlers and jobs out of scope, and the doc says why |
| Backup: DynamoDB backup and restore are real; the backup job's role permissions are enforced (AWS's AccessDenied message); `AWSBackupServiceRolePolicyForBackup` and `…ForRestores` exist; restore onto an existing table name fails with "Table already exists" | M2's job verdicts; the Try it |
| S3, EBS and EFS backups complete with 0 bytes; their restores fail with "this emulator performs no restore of a … recovery point" | M3 offers restore for DynamoDB only, and says why |
| Vault Lock blocks `DeleteRecoveryPoint`; a non-empty vault can't be deleted; copy jobs work; plans validate cron and lifecycle; a plan may name a missing vault; access policies aren't enforced; restores and trust policies aren't checked | M2 notes; the doc lists the differences |
| Tagging API: a Glue crawler is returned; an Athena workgroup isn't | *Resources by tag*: measure catalog tables, vaults and plans in M0 |
| Not measured: Terraform for the three services, whether a backup plan's schedule starts jobs, removing a governance-mode Vault Lock, Parquet over 10,000 rows from several files, `UNLOAD` | Measure in M0 what M1–M4 need |

## Scope
- **M0:** the three docs, with the facts above, plus Terraform for the three services.
- **M1:** the query editor and history, saved queries, workgroups; the Data Catalog's databases and tables; Backup's vaults, plans and jobs. Navigation (Athena and Glue under "Analytics", Backup under "Storage"), home counts (workgroups or catalog tables, vaults), *Resources by tag* where the tagging API allows.
- **M2:** the query, backup job, restore job and plan selection explanations.
- **M3:** queries, workgroups, partitions, results cleanup; Glue databases and tables; vaults, lock, backups, DynamoDB restores, copies, plans and selections.
- **M4:** the two Try its above, run on the emulator with the lesson's own steps.

## User stories
- **AT-1:** Write SQL over files in S3, run it, and see the rows, what it scanned and what it would cost on AWS.
- **AT-2:** Find out why a query failed, and how to make a query scan less.
- **GL-1:** See the catalog's databases and tables with their columns, files and partitions.
- **BK-1:** See vaults with their recovery points, plans with what they protect, and every job with its state.
- **BK-2:** Find out why a backup or restore failed.
- **BK-3 (M3):** Back up a DynamoDB table and restore it; lock a vault; set up a plan by tag.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/glue/catalog` | Glue `GetDatabases`, `GetTables` (names, columns, partition keys) |
| GET | `/glue/tables/detail?database=&name=` | Glue `GetTable`, `GetPartitions`; S3 `ListObjectsV2` under the location, `GetObject` (the first 1 KB of a file, for the header check); the verdict and checks |
| POST | `/athena/queries` (`{ sql, database, workgroup, outputLocation }`) | `StartQueryExecution` |
| GET | `/athena/queries?workgroup=&next=` | `ListQueryExecutions`, `BatchGetQueryExecution` (50 a page) |
| GET | `/athena/queries/detail?id=&next=` | `GetQueryExecution`, `GetQueryResults` (500 rows a page); the verdict, cost and "scan less" checks (Glue `GetTable` for the tables it read) |
| POST | `/athena/queries/stop` (`{ id }`) | `StopQueryExecution` |
| GET, PUT, DELETE | `/athena/workgroups` (M3) | `ListWorkGroups`, `GetWorkGroup`, `CreateWorkGroup`, `UpdateWorkGroup`, `DeleteWorkGroup` |
| GET, PUT, DELETE | `/athena/saved-queries` (M3) | `ListNamedQueries`, `BatchGetNamedQuery`, `CreateNamedQuery`, `DeleteNamedQuery` |
| POST | `/athena/partitions/load` (`{ database, table, workgroup }`), `/athena/results/cleanup` (`{ workgroup }`) (M3) | `StartQueryExecution` (`MSCK REPAIR TABLE`, waiting for it to end); S3 `ListObjectsV2`, `DeleteObjects` (only `<query id>.csv`, `.csv.metadata` and `.txt` under the output location) |
| PUT, DELETE | `/glue/databases` (`{ name, description }`, `?name=`), DELETE `/glue/tables?database=&name=` (M3) | `CreateDatabase`, `DeleteDatabase`, `DeleteTable` |
| GET | `/backup/vaults`, `/backup/vaults/detail?name=` | `ListBackupVaults`, `DescribeBackupVault`, `ListRecoveryPointsByBackupVault`, `GetBackupVaultAccessPolicy` |
| PUT, DELETE, POST | `/backup/vaults` (`{ name }`, `?name=`), `/backup/vaults/lock` (`{ name, remove, minDays, maxDays, changeableDays }`) (M3) | `CreateBackupVault`, `DeleteBackupVault`, `PutBackupVaultLockConfiguration`, `DeleteBackupVaultLockConfiguration` |
| DELETE | `/backup/recovery-points?vault=&arn=` (M3) | `DeleteRecoveryPoint` |
| GET | `/backup/plans`, `/backup/plans/detail?id=` | `ListBackupPlans`, `GetBackupPlan`, `ListBackupSelections`, `GetBackupSelection`; the resources each selection picks (read as for `/backup/resources`), and checks |
| PUT, DELETE | `/backup/plans` (one rule; `id` to update; deleting removes the selections first), `/backup/selections` (`{ planId, name, roleArn, tagKey, tagValue, resources }`, `?planId=&id=`) (M3) | `CreateBackupPlan`, `UpdateBackupPlan`, `DeleteBackupPlan`, `CreateBackupSelection`, `DeleteBackupSelection` |
| GET | `/backup/jobs?kind=backup\|restore\|copy`, `/backup/jobs/detail?kind=&id=` | `ListBackupJobs`, `ListRestoreJobs`, `ListCopyJobs`, `DescribeBackupJob`, `DescribeRestoreJob`, `DescribeCopyJob`; the verdict (IAM `ListAttachedRolePolicies` for the role) |
| GET | `/backup/resources` | The resources a backup can protect, read from DynamoDB, S3, EC2 and EFS (`ListProtectedResources` is NotImplemented), with whether the emulator restores their type |
| POST | `/backup/jobs` (`{ vault, resourceArn, roleArn }`), `/backup/restores` (`{ recoveryPointArn, roleArn, tableName }`), `/backup/copies` (`{ recoveryPointArn, sourceVault, targetVault, roleArn }`) (M3) | `StartBackupJob`, `GetRecoveryPointRestoreMetadata`, `StartRestoreJob`, `StartCopyJob` |

New error codes:
- 404: `QUERY_NOT_FOUND`, `TABLE_NOT_FOUND`, `DATABASE_NOT_FOUND`, `WORKGROUP_NOT_FOUND`, `SAVED_QUERY_NOT_FOUND`, `VAULT_NOT_FOUND` (the emulator answers `AccessDeniedException` "Insufficient privileges" for a missing vault), `PLAN_NOT_FOUND`, `SELECTION_NOT_FOUND`, `JOB_NOT_FOUND`, `RECOVERY_POINT_NOT_FOUND`.
- 409: `WORKGROUP_EXISTS`, `DATABASE_EXISTS`, `VAULT_EXISTS`, `VAULT_NOT_EMPTY`, `VAULT_LOCKED`, `PLAN_HAS_SELECTIONS`.
- 400: `NO_OUTPUT_LOCATION`, `SQL_REFUSED` (a statement refused at start, with the engine's message), `PRIMARY_WORKGROUP` (it can't be deleted). Other refusals come as 400 `AWS_VALIDATION_ERROR` with AWS's message.

**SDKs:**
- Next.js: `@aws-sdk/client-athena`, `@aws-sdk/client-glue`, `@aws-sdk/client-backup`, and `@aws-sdk/core` for `AwsJson1_1Protocol`: the Athena client (3.1185) sends REST-JSON, which the emulator doesn't answer, so the console sets it back to JSON 1.1.
- Rust: `aws-sdk-athena`, `aws-sdk-glue`, `aws-sdk-backup`. Three new SDK crates (Glue's is large): build once with `-j 1`, with the test servers stopped, and add them to the `opt-level = 0` profile list.

## Build plan
1. M0 docs, with Terraform measured for the three services on the test emulator.
2. M1 and M2 for Athena and Glue, then for Backup:
   - The Next.js server and routes first, then pages under three new services: "Athena" and "Glue" (Analytics) and "AWS Backup" (Storage).
   - Then the Rust API (a background agent, as for epics 19 to 25) and parity steps.
   - Parity compares rows, states, verdicts and bytes scanned, not query IDs, times or job IDs. Each step makes its own tables, queries and jobs, and uses its own output prefix.
3. M3, then M4's Try its. Each is run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them, one at a time:
   - a query with no output location, a missing table (in the wrong database), a missing column, a statement the engine refuses, a CTAS over 10,000 rows;
   - a CSV query against the same data as Parquet, partitioned and not;
   - a backup with a role lacking permissions, of a missing table, to a missing vault;
   - an S3 restore, a restore onto an existing table name;
   - deleting a recovery point in a locked vault, deleting a non-empty vault.
5. Browser tests, design checks, docs and navigation (epic 12's steps). Test on a separate emulator; keep each test's output bucket under 1,000 objects.

## What was built (2026-12-08)
- **M0:** `docs/aws-emulator/athena.md`, `glue.md` and `backup.md`, with Terraform measured (bucket, workgroup with an enforced output location, Glue database and table, named query, DynamoDB table, Backup role, vault, plan and selection: 14 resources, re-planned with no changes). The build found two more facts: **Athena's JavaScript SDK (3.1185) and Rust crate (1.134) send REST-JSON**, which the emulator doesn't answer (the console sets the JS client back to JSON 1.1 and pins `aws-sdk-athena` 1.133); and a missing saved query or backup plan comes back as `InvalidRequestException` "NamedQuery: … does not exist" and `InvalidParameterValueException` "… does not name a backup plan", mapped to `SAVED_QUERY_NOT_FOUND` and `PLAN_NOT_FOUND`.
- **M1–M3:**
  - Athena pages: `/athena` (the query editor: database, workgroup and its output location, the database's tables with their columns, Preview; run with ⌘/Ctrl + Enter, save; a result location field when the workgroup has none); `/athena/query?id=` (the result, SQL and details, cancel, open in editor); `/athena/history`, `/athena/saved`, `/athena/workgroups` (create, edit, delete, clean up result files).
  - Glue pages: `/glue` (databases and their tables; create and delete databases; Query); `/glue/table?database=&name=` (can it be queried, columns, partitions and unloaded folders, files, details, properties, DDL; Load partitions, Query table, Delete).
  - Backup pages: `/backup` (jobs by kind), `/backup/job?kind=&id=` (why it failed, with Attach the policy and Back up again), `/backup/resources` (Back up now), `/backup/vaults` and `/backup/vault?name=` (recovery points with Restore, Copy and Delete; Vault Lock; access policy), `/backup/plans` and `/backup/plan?id=` (what it protects, rules, resource assignments by tag or ARN).
  - Explanations are written by the API: a query's verdict, cost on AWS and "scan less" checks from the tables it read, and why it failed (the database that has the missing table, the columns that exist, the 10,000-row limit, a statement the engine can't run); a table's checks from its files (location, format, compression, an unskipped header, unloaded partitions, bucket fill); a backup or restore job's verdict from its role (trust, managed policy, the action refused) and message; a plan's checks (missing vault, schedules that never run here, what each assignment picks now).
  - Every case in step 4 of the build plan gave its result and named its cause, through the pages or the API.
  - Navigation (Athena and Glue Data Catalog under Analytics after Kinesis, AWS Backup under Storage after DynamoDB in the favorites order), home counts for workgroups, catalog tables and vaults, *Resources by tag* links Glue databases.
- Not built: Spark notebooks, federated queries, prepared statements, capacity reservations; Glue crawlers, jobs and table editing (tables are made with DDL); Backup Audit Manager, restore testing, legal holds, vault access policy editing, plans with more than one rule, restores of other types than DynamoDB (the emulator performs none).
- **M4:** a Try it in unit 14's `data-lakes.md` (a 10,000-row CSV scans 111.9 KB; a missing column is explained; CTAS to partitioned Parquet scans 2.3 KB, and a partition filter 801 bytes) and one in unit 15's `aws-backup.md` (a backup with a role without permissions fails and names `dynamodb:CreateBackup`; the policy is attached from the page; a lost item comes back in a restore to a new table; a locked vault refuses to delete the recovery point).

  Both were run on the emulator with the lessons' own steps.
- **Rust:** crates `backend/crates/athena`, `glue` and `backup`, parity steps in `scripts/api-parity.py` (`epic26`: 271 steps, 0 mismatches). The browser tests and both Try its pass against the Rust API too.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The docs | – | `athena.md`, `glue.md` and `backup.md` hold the facts above and Terraform |
| M1: See | AT-1, GL-1, BK-1 | Tables made with Athena DDL, Glue or Terraform show with their files and partitions; queries run with their rows and bytes scanned; vaults, plans and jobs made with the CLI or Terraform show |
| M2: Explain | AT-2, BK-2 | Each case in step 4 of the build plan gives its result and names its cause |
| M3: Change state | AT-1, BK-3 | Workgroups, partitions, Glue databases, vaults, locks, backups, restores and plans can be managed from the console |
| M4: The course | – | Units 14 and 15 have the two Try its, run on the emulator |
