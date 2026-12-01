# Epic 10: RDS

| | |
|---|---|
| **Status** | M0 and M1 (2026-11-30) and M2 (2026-12-01) built, in both APIs and the console. **Finished:** M3 (SQL editor) was dropped on 2026-12-01 |
| **Goal** | A developer who creates databases with Terraform can see them, with their network, snapshots and secrets, and manage their life cycle |
| **Depends on** | Epic 7 (VPC), Epic 6 (Secrets Manager) |
| **Background** | [docs/aws-emulator/rds.md](../../docs/aws-emulator/rds.md) |

## Recommendation
**M0, M1 and M2 are built. M3 is dropped.**

| Milestone | Worth it? | Why |
|---|---|---|
| **M0: Protect databases from a VPC delete** | **Done** | "Delete VPC" deleted a VPC under a running database, in both APIs. AWS refuses |
| **M1: See** | **Done** | The control plane is faithful (79%), Terraform has no drift, and the database tier completes the VPC map |
| **M2: Manage** | **Done** | Create, stop, start, snapshot and restore work, with data |
| **M3: SQL editor** | **Dropped** | It works over HTTPS with no restart, but only for Aurora clusters, on an engine that can't run real migrations. A real PostgreSQL container and a database client are better |

## Important limitation
Every RDS page says so:

> AWS Emulator creates databases that answer simple SQL, but not real migrations: use a PostgreSQL or MySQL container for your app. Databases aren't attached to their network.

## Emulator facts this epic relies on (measured)
| Fact | Design impact |
|---|---|
| A database leaves no network interface, and its VPC can be deleted | M0: the topology lists databases (by their subnet group's VPC), EFS mount targets and transit gateway attachments as blockers. `delete-next`, and deleting one subnet or security group, refuse before touching anything |
| The RDS API also lists DocumentDB and Neptune clusters | They are protected the same way |
| OpenSearch, Redshift, EKS, MSK, MQ, MemoryDB, DAX, FSx and VPC links have no interface either, and no API lists them by VPC | The delete dialog says that the console can't see them |
| The endpoint is inside the container, and the requested port is ignored | Shown with a ready `docker run … psql` command, never as a link. 1.0.828 says `127.0.0.1` where 1.0.635 says `0.0.0.0`: the command uses the port only |
| `ManageMasterUserPassword` makes a real secret | The create form uses it, and nothing else: **the console never sees or sends a password**. The page links to the secret |
| Much is accepted that AWS refuses: reserved user names, bad database names, security groups that are missing or of another VPC, stopping a replica or its source, deleting automated snapshots… (the list is in [rds.md](../../docs/aws-emulator/rds.md)) | Both APIs check first |
| Databases are public by default, and without security groups one that doesn't exist is named | Both APIs ask for a private one, with the VPC's default group |
| States, pending changes and refusals are correct | Actions are offered by state; pending values are shown next to the current ones |
| Restoring a snapshot makes a new instance with the data | "Restore" asks for a new identifier |
| `available` within 2 s | Poll every 2 s while a state is changing |
| The Data API ignores wrong passwords and answers for stopped clusters | M3 (dropped) would have said so, and refused a stopped cluster itself |
| One statement per call, at most 65,536 characters | M3 (dropped) would have checked it before sending |

## Scope
**In scope**
- **M0:** databases, EFS mount targets and transit gateway attachments as VPC blockers, in the delete dialog and in both APIs, with permanent steps in `make parity`.
- **M1:** Databases (instances and clusters in one list, as on AWS), their pages (configuration, network, pending changes, tags, log, events), snapshots, subnet groups, parameter groups (read only). Databases on the VPC map and in a tab of the VPC page, and linked from a refused delete.
- **M2:** create an instance (PostgreSQL, MySQL, MariaDB; managed password; subnet group and security groups), stop, start, reboot, change class and storage (now or later), deletion protection, snapshots, restore, delete (with or without a final snapshot).
- **M3 (dropped):** SQL editor for Aurora clusters through the Data API.

**Out of scope**
- Connecting to a database from the console, importing or exporting data: use a database client.
- Oracle, SQL Server, proxies, global clusters, blue/green deployments, performance insights.
- Typing a master password: only managed ones.

## User stories
- **RDS-0:** Deleting a VPC that holds a database (or an EFS mount target) is refused, with its name, and nothing is touched.
- **RDS-1:** List databases with engine, state, class, VPC and endpoint; clusters with their instances.
- **RDS-2:** Open one: configuration, network, pending changes, tags, events, log file; link to its secret, subnets and security groups.
- **RDS-3:** List snapshots, subnet groups and parameter groups.
- **RDS-4:** See databases on the VPC map and on the VPC page.
- **RDS-5:** Create a PostgreSQL, MySQL or MariaDB instance with a managed password.
- **RDS-6:** Stop, start, reboot; change class or storage, now or in the next window; deletion protection.
- **RDS-7:** Take, restore and delete snapshots. Delete an instance, with or without a final snapshot.
- **RDS-8 (dropped):** Run one SQL statement on an Aurora cluster, with results as a table.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/rds/databases[?vpc=]` | `DescribeDBInstances` + `DescribeDBClusters`; `CreateDBInstance` (managed password) |
| GET / DELETE | `/rds/instances/:id` (`DELETE`: `?finalSnapshot=` **or** `?skipFinalSnapshot=true`, never neither) | `DescribeDBInstances`, `DescribeEvents`, `DescribeDBLogFiles`; `DeleteDBInstance` |
| PATCH | `/rds/instances/:id` | `ModifyDBInstance` (class, storage, protection; now or later) |
| POST | `/rds/instances/:id/actions` | `Stop/Start/RebootDBInstance` |
| GET | `/rds/instances/:id/log?file=` | `DownloadDBLogFilePortion` |
| GET | `/rds/clusters/:id` | `DescribeDBClusters` |
| GET / POST / DELETE | `/rds/snapshots[?id=]` | `DescribeDBSnapshots`, `CreateDBSnapshot`, `DeleteDBSnapshot` |
| POST | `/rds/snapshots/restore` | `RestoreDBInstanceFromDBSnapshot` (managed password) |
| GET | `/rds/options?engine=[&version=]` | `DescribeDBEngineVersions`, `DescribeOrderableDBInstanceOptions` |
| GET | `/rds/subnet-groups`, `/rds/parameter-groups[/:name]` | `DescribeDBSubnetGroups`, `DescribeDBParameterGroups`, `DescribeDBParameters` |
| POST | `/rds/clusters/:id/sql` (M3) | `ExecuteStatement` (dropped) |

`GET /vpc/vpcs/:id` gains `databases`, and a blocker has its `kind` (`interface`, `load-balancer`, `database`, `mount-target`, `transit-gateway`). A refused delete names them in `details.blockers`.

New error codes: `DATABASE_NOT_FOUND`, `LOG_FILE_NOT_FOUND`, `PARAMETER_GROUP_NOT_FOUND`, `SNAPSHOT_NOT_FOUND` (404); `DATABASE_ALREADY_EXISTS`, `SNAPSHOT_ALREADY_EXISTS`, `INVALID_DATABASE_STATE` (409). `DELETION_PROTECTED` is reused.

## Build plan
1. **M0 first, on its own.** It needs `aws-sdk-rds` and `aws-sdk-efs` in the Rust VPC crate, and no pages. Measured build cost: RDS 41 s and 2.7 GB of memory (with the `aws-sdk-ec2` profile if needed), EFS 8 s, RDS Data 4 s.
2. Check the protection by removing it on purpose: the parity steps must fail, as for Epic 9.
3. M1: both APIs, parity steps with their own VPC, pages under "Amazon RDS" in the side nav (`/rds/databases`, `/rds/snapshots`, `/rds/subnet-groups`, `/rds/parameter-groups`).
4. Add a small PostgreSQL instance to `infra/terraform-example` (about 80 s longer). Its password is managed, so no secret is written in the file or the state.
5. M2. M3 was dropped.

## Built (M0)
- The protection, in both APIs and in the delete dialog.
- `make parity` creates each kind of resource itself, in a VPC of its own, with a small signed client (the console can't create them yet), and checks that deleting the VPC, a subnet or a security group is refused and touches nothing.
- **Proven by breaking it:** each protection was removed in each API, one at a time, and parity failed every time, in that API only.

## Built (M1)
- **Databases** (`/rds/databases`): clusters with their members under them, then instances. Instance and cluster pages: summary, what waits for the maintenance window, configuration, network, replicas, events, log, tags. The master password links to its secret; no password is ever read.
- **Connect:** a ready command for PostgreSQL instances. The browser test runs it, with the password from the secret.
- **Snapshots, subnet groups, parameter groups** (read only).
- **VPC:** databases on the map (a diamond, in each subnet they may live in), a Databases tab, and links from the refused delete.
- **Terraform example:** a subnet group, a security group and a PostgreSQL instance with a managed password, so that none is in the file or the state.

## Built (M2)
- **Create** (`/rds/databases/create`): PostgreSQL, MySQL or MariaDB, any version and class that can be ordered, storage, network, backups, protection. The password is always a managed one.
- **On the instance page:** start, stop, reboot, modify (class and storage, now or in the window; choosing the current value cancels what waits), deletion protection, snapshot, delete. Each is offered only when the API accepts it.
- **Delete** asks for a final snapshot or a clear "delete the data". The API refuses a delete that says neither.
- **Snapshots:** restore into a new database, delete. Automated ones can only be restored. Clusters' are read only.
- **Connect** for MySQL and MariaDB too. The browser test runs the MySQL command, with a smaller image of the same client.
- What AWS refuses and the emulator accepts is refused in both APIs, with steps in `make parity`.

Not built: creating subnet groups and parameter groups, and anything that changes a cluster. Use Terraform.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: Protect | RDS-0 | "Delete VPC" is refused under a database and under a mount target, in both APIs, and parity proves it |
| M1: See | RDS-1 to RDS-4 | A database made by Terraform shows on its page and on the VPC map |
| M2: Manage | RDS-5 to RDS-7 | A database can be created, stopped, snapshotted, restored and deleted from the console |
| M3: SQL (dropped) | RDS-8 | A statement runs on an Aurora cluster and shows its rows |
