Moving a database means two jobs: the **schema** (tables, views, stored procedures, functions) and the **data**. When the engine stays the same, both move together. When it changes, from Oracle to PostgreSQL for example, the schema must be converted first. AWS has a tool for each job.

## AWS Database Migration Service

**AWS DMS** copies data from a source database to a target, with the **source still running** while it copies. Applications keep working until the cutover, which makes the downtime short.

| Part | What it is |
|---|---|
| **Replication instance**, or **DMS Serverless** | The compute that runs the copy. Serverless provisions and scales capacity for you, billed per hour of capacity used |
| **Source and target endpoints** | Connection details for each database |
| **Replication task** | What to copy, and how |

A task runs in one of three modes:

| Mode | Use |
|---|---|
| **Full load** | Copy everything once; fine when the source can stop during the copy |
| **Full load + ongoing replication (CDC)** | Copy everything, then keep applying changes read from the source's transaction log, until you cut over: the usual choice for minimal downtime |
| **CDC only** | Apply changes only, after another tool did the bulk load (such as a native dump) |

Change data capture also makes DMS useful beyond migrations: keeping a copy in another Region or engine in sync, or streaming changes to **S3**, **Kinesis Data Streams** or **OpenSearch** for analytics.

Sources and targets include Oracle, SQL Server, MySQL, MariaDB, PostgreSQL, Db2, SAP ASE, MongoDB and Amazon DocumentDB, on-premises, on EC2 or in RDS. Targets also include Aurora, Redshift, **DynamoDB**, S3, Kinesis Data Streams and Neptune.

For a **homogeneous** migration (same engine, such as PostgreSQL to RDS for PostgreSQL), DMS also has **homogeneous data migrations**, which use the engine's native tools for you, serverless.

**Trap:** DMS moves data and creates simple tables, but **doesn't convert** stored procedures, triggers or secondary indexes from one engine to another. For a heterogeneous migration, convert the schema first.

## Converting the schema

| | **DMS Schema Conversion** | **AWS Schema Conversion Tool (SCT)** |
|---|---|---|
| What it is | A **fully managed** feature in the DMS console and API | A **desktop application** you download and run |
| Cost | **Free to use**; you pay only for the S3 storage it uses | Free download |
| Engine | Built on SCT's conversion engine, with **generative AI** for objects the rules can't convert, on some paths | Rules-based |
| Targets | Aurora or RDS for PostgreSQL and MySQL, RDS for Db2, and Redshift (from Oracle) | More, including data warehouses (Teradata, Netezza, Snowflake and others to Redshift) |
| Extras | Assessment report, extension packs | Also converts application SQL and ETL scripts |

DMS Schema Conversion's paths today: Oracle and SQL Server to Aurora or RDS for PostgreSQL or MySQL; Oracle to Redshift; PostgreSQL to MySQL and MySQL to PostgreSQL; Db2 for LUW and Db2 for z/OS to PostgreSQL; Db2 for z/OS to RDS for Db2; SAP ASE to PostgreSQL.

Both produce an **assessment report**: what converts automatically, and what needs a person. Neither moves data: DMS does that.

Older material says SCT is the only way to convert a schema. DMS Schema Conversion has been the managed alternative since November 2022; SCT is still used for paths and code the managed feature doesn't cover.

## The usual heterogeneous recipe

1. Run the assessment (DMS Schema Conversion or SCT) to see the effort.
2. Convert the schema and apply it to the target, fixing what didn't convert.
3. Run a DMS task: **full load + CDC**.
4. When the target has caught up, stop writes, let the last changes arrive, point the application at the target.

## Other database moves

| Requirement | Choose |
|---|---|
| Oracle on-premises to Aurora PostgreSQL, minimal downtime | Schema conversion, then DMS full load + CDC |
| SQL Server to RDS for SQL Server, same engine | Native backup and restore through S3, or DMS |
| RDS for MySQL to Aurora MySQL | An Aurora read replica of the RDS instance, promoted at cutover (or a snapshot restore) |
| Stream every change in a database to a data lake in S3 | DMS with CDC, S3 as target |
| Migrate without managing replication instances | DMS Serverless |

**Trap:** "No downtime is acceptable during a multi-terabyte migration" still means DMS with CDC (minimal downtime), not a long outage for a dump and restore. Very large initial loads over a slow link were once done with Snowball Edge; that path is closed to new customers (lesson 5).
