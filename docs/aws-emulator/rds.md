# Amazon RDS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-30 and 2026-12-01) in Docker on macOS, with the AWS CLI v2, psql 17, the MariaDB client and Terraform (provider 5.x). Lines marked **measured** come from our own probes. The newer 1.0.828 was tested in a separate container: see §5.

## 1. In one minute
RDS runs relational databases. A **DB instance** is one database server (PostgreSQL, MySQL, MariaDB…). An **Aurora cluster** is a storage volume shared by one writer and up to 15 readers; its instances hold no data of their own.

- A **DB subnet group** says in which subnets (at least two zones) a database may live.
- **Security groups** say who can connect. **Parameter groups** hold engine settings.
- **Snapshots** are copies; restoring one makes a **new** instance.
- The **Data API** (Aurora only) runs SQL over HTTPS instead of a database connection. The password comes from a Secrets Manager secret.

## 2. How the API works
The control plane uses the query protocol with XML responses, like IAM. Instances are named by an identifier. The Data API is a separate JSON service (`rds-data`).

## 3. What AWS Emulator gives you
- **Fidelity (1.0.635):** RDS 640 of 815 checks pass (**79%**), Data API 74 of 89 (**83%**).
- **The control plane is good. A database answers SQL, but the engine behind it is small.**

| Area | Result (measured) |
|---|---|
| Engines | PostgreSQL, MySQL, MariaDB, Aurora (both), Oracle and SQL Server are listed and can be created. PostgreSQL, MySQL, MariaDB and the Aurora Data API were tested with SQL |
| Create | `available` within 1–2 s. Unknown engines, versions and classes, too little storage, short passwords and bad identifiers are refused, as on AWS |
| Managed password | `ManageMasterUserPassword` makes a real secret (`rds!db-…`) in Secrets Manager. It is deleted with the database |
| What can be ordered | All engine versions, and the classes of each (`DescribeOrderableDBInstanceOptions`) |
| Stop, start, reboot, modify | Correct states and refusals (`InvalidDBInstanceState`). Data is kept, and so is the port. A stopped PostgreSQL refuses connections |
| Apply now or later | `PendingModifiedValues` works. Asking for the current value cancels a change that waits; applying one change now applies all that wait. Storage can't shrink, and grows by at least 10%. Every instance and cluster gets the same default maintenance window, `mon:08:00-mon:08:30` (UTC); a change made "later" during that half hour is applied within seconds (measured 2026-12-07, which broke the parity steps that expect it to wait) |
| Deletion protection | Enforced |
| Snapshots | Manual and automated. **Restoring gives a new instance with the data.** With a managed password it gets its own secret, and the source's password doesn't work there. Deleting a database deletes its automated snapshots |
| Read replica | Created, and sees the source's data. Deleting the source makes it a database of its own |
| Logs, events, parameters | One log file; created / stopped / started / restarted events; 23 parameters (AWS has hundreds) |
| **Endpoint** | **`0.0.0.0:<port>`, inside the emulator container.** The port you ask for is ignored |
| **Network** | **A database leaves no network interface**, so the emulator lets you delete its subnets, security group and even its VPC. AWS refuses. **The console refuses too**, in both APIs. Many other services have the same gap: see [vpc.md](vpc.md) |
| Without a subnet group | The `default` one, in the default VPC. A fresh emulator gives it a VPC that doesn't exist. Without security groups, a database names one that doesn't exist |
| Accepted here, refused by AWS | Reserved user names (`admin` and `user` on PostgreSQL: AWS publishes no full list, so these come from other sources), bad database names, a security group that doesn't exist **or belongs to another VPC**, stopping a replica or its source, rebooting twice, a snapshot of a cluster's instance, a final snapshot of a replica, deletion protection on a cluster's instance, **deleting an automated snapshot**. The console refuses these, in both APIs |
| Different defaults | `PubliclyAccessible` is on, and without security groups one that doesn't exist is named. The console asks for private, and for the VPC's default group. Snapshot names keep their case (AWS lowers them, and so does the console) |
| Terraform | `aws_db_instance`, `aws_db_subnet_group` and `aws_db_parameter_group` apply, re-plan with **no changes**, and destroy. The instance takes about 80 s: the provider waits before it checks. Also MySQL `engine_version = "8.0"` with `multi_az = true` and `manage_master_user_password` (2026-12-03) |

### SQL on a PostgreSQL instance (measured: 16 of 39 statements fail)
| Works | Fails |
|---|---|
| Plain tables, foreign keys, unique indexes, views, `serial` | `default now()` and other function defaults, **identity columns** |
| `INSERT … RETURNING`, upsert, joins, CTEs, window functions | `CREATE SCHEMA`, `CREATE TYPE … AS ENUM`, `ALTER COLUMN … TYPE` |
| `jsonb ->>`, numeric, transactions and rollback | Functions, triggers, arrays, `LISTEN`, advisory locks |
| `information_schema`, passwords (a wrong one is refused) | psql's `\d` and `\dt`, date arithmetic |

So **real migrations and ORMs fail**. `EXPLAIN` shows why: the engine is SQLite-like.

### Migration tools and ORMs (measured 2026-12-02, PostgreSQL)
| Tool | Result |
|---|---|
| **golang-migrate** (`migrate up`) | Fails before the first migration: `pg_advisory_lock` isn't supported |
| **Alembic** / **SQLAlchemy** (FastAPI) | **SQLAlchemy can't even connect**: it reads `pg_type`, then `SHOW TRANSACTION ISOLATION LEVEL`, and neither exists. An app using SQLAlchemy fails at startup |
| **Prisma** (`migrate deploy`, NestJS) | Fails on its first step: *"this endpoint returns results in the text format only"*. Prisma Client uses the same engine (not tried) |
| `default now()` | A syntax error; `DEFAULT CURRENT_TIMESTAMP` works |
| TLS | Required: without it, *"no pg_hba.conf entry … no encryption"* |
| `CREATE DATABASE` | Works, and the new database accepts connections |
| **Prisma's migration SQL, applied by hand with psql** | The table is created, then **every insert fails**: *"NOT NULL constraint failed: User.id"*. `SERIAL NOT NULL` with a separate primary key constraint doesn't number rows. The error names the engine inside (SQLite) |
| golang-migrate's SQL by hand | `default now()` fails, and the error names the table `main.users` |

### Reaching a database from another container (measured 2026-12-02)
| From | Reaches it? |
|---|---|
| A container joined to the emulator's network (`--network container:aws-emulator-9297`) | Yes, at the reported address (`0.0.0.0:<port>`) or `127.0.0.1:<port>` |
| A container on Docker's network, at the emulator container's address | **Yes, with no restart and no port range**. The address changes when the emulator restarts |
| `host.docker.internal:<port>`, or your machine at `127.0.0.1:<port>` | Only with `EMULATOR_LISTENER_PORT_RANGE` published, which needs a restart |


### SQL on MySQL and MariaDB instances (measured)
Tables with `auto_increment` and `default current_timestamp`, inserts, selects and JSON columns work, and a wrong password is refused. `SHOW TABLES`, `DESCRIBE`, `ENUM` and `ALTER TABLE … MODIFY` fail. Connect without TLS (`--skip-ssl`).

### Data API (Aurora clusters only)
| Area | Result (measured) |
|---|---|
| Works | Statements, typed parameters, transactions, column metadata, JSON results, aurora-postgresql and aurora-mysql. A cluster answers even without an instance |
| Same SQL limits | As above: `default now()` fails |
| Limits | One statement per call, at most 65,536 characters. A cluster must have the HTTP endpoint enabled |
| **Passwords** | **Not checked:** a secret with a wrong password works. A missing secret is refused |
| **Stopped clusters** | **Still answer.** AWS refuses |
| Not on instances | Only cluster ARNs are accepted, as on AWS |

## 4. Using it
```bash
aws rds create-db-cluster --db-cluster-identifier shop --engine aurora-postgresql \
  --master-username app --manage-master-user-password --database-name shop --enable-http-endpoint
CLUSTER=$(aws rds describe-db-clusters --db-cluster-identifier shop --query 'DBClusters[0].DBClusterArn' --output text)
SECRET=$(aws rds describe-db-clusters --db-cluster-identifier shop --query 'DBClusters[0].MasterUserSecret.SecretArn' --output text)
aws rds-data execute-statement --resource-arn $CLUSTER --secret-arn $SECRET --database shop --sql 'select 1'
```

To connect with psql, the port must be published from the container. `EMULATOR_LISTENER_PORT_RANGE=9400-9409` makes databases **and load balancers** take their ports from that range (measured). When it is used up, creating one fails (`InternalFailure … listener port range exhausted`). Setting it means restarting the emulator, which **loses all data**.

## 5. Newer releases
`Dockerfile` installs the latest LTS package, so an image built today has **1.0.828**, while one built on 2026-11-27 has 1.0.635. For RDS, we found two differences: the endpoint is `127.0.0.1:<port>`, and a missing security group is refused. SQL, the Data API, Terraform and the network gap are the same. Outside RDS, one load balancer target that answered was reported `healthy` (1.0.635: `unhealthy`), though forwarding still returned 502.

## 6. Practical rules
1. Use it to check **infrastructure code**: Terraform, parameter and subnet groups, snapshots, secrets.
2. Use a **real PostgreSQL or MySQL container** for your app, its migrations and its tests.
3. Data API code can be tested, but test passwords and stopped clusters on AWS.
4. Delete databases before their network. The console stops you; the AWS CLI and the emulator don't.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator) (fidelity scores, `issues/`)
- [Amazon RDS user guide](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/), [Data API](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/data-api.html)
- Our probe scripts (AWS CLI v2, psql, Terraform), 2026-11-30
