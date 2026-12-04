Relational questions usually hide one deciding phrase. Find it, then rule out the options that answer a different problem. This table collects the phrases from this unit; this unit's lab then asks you to put a cache in front of a database in the designer.

## The deciding phrase

| The question says | Choose | Not |
|---|---|---|
| Survive a zone failure, automatic failover, no data loss | RDS **Multi-AZ** (or Aurora with a replica in another zone) | A read replica: its failover is a manual promotion |
| Highly available, and the standbys should serve reads, MySQL or PostgreSQL, not Aurora | RDS **Multi-AZ DB cluster** | A Multi-AZ DB instance: its standby can't be read |
| Reports slow down the main database | A **read replica**, or an Aurora **custom endpoint** | Multi-AZ, a bigger instance |
| Same queries repeated many times, sub-millisecond reads | **ElastiCache** in front of the database | More read replicas |
| Faster reads, no change to the application at all | A larger instance class | ElastiCache: the application must call it |
| Lambda opens too many connections | **RDS Proxy** | A larger instance class |
| No password in code, access managed in IAM | **IAM database authentication** | A password in an environment variable |
| Storage fills up unpredictably | **Storage autoscaling** with a maximum | An alarm and a manual resize |
| Undo a mistake from this morning | **Point-in-time restore** (new instance); Backtrack for Aurora MySQL | Last night's snapshot |
| Encrypt an existing unencrypted database | Snapshot, **encrypted copy**, restore | "Modify and turn on encryption": not possible |
| DR in another Region, RPO about a second, Aurora | **Aurora Global Database** | Cross-Region snapshot copies |
| DR in another Region, RDS, RPO of minutes | **Cross-Region read replica**, promoted when needed | Multi-AZ: it stays in one Region |
| Unknown or spiky load, pay for what you use | **Aurora Serverless** | A provisioned instance sized for the peak |
| Idle for hours, short wait on first use is fine | Aurora Serverless with **0 ACUs** (auto-pause) | A 24/7 provisioned instance |
| Aurora bill dominated by I/O | **Aurora I/O-Optimized** | A bigger instance |
| Steady 24/7 database, lowest cost | **Reserved DB instances** or **Database Savings Plans** | On-demand instances |
| Oracle or SQL Server, managed | **RDS** for that engine | Aurora: MySQL and PostgreSQL only |
| Sessions lost when instances scale in | Sessions in **ElastiCache** (Valkey or Redis OSS) | Sticky sessions alone |
| Cache with sorted sets, replication or failover | **Valkey** or Redis OSS | Memcached |
| Cache with no sizing or node management | **ElastiCache Serverless** | A node-based cluster |

## Three habits

1. **Availability or scale?** Multi-AZ is for availability; replicas and caches are for read scale. An option that mixes them up is wrong.
2. **Same Region or another?** Multi-AZ never leaves the Region. Cross-Region needs a replica, a global database or copied snapshots.
3. **Who changes what?** A cache needs new code. A read replica needs the application to send reads to another endpoint. RDS Proxy needs only a new endpoint, with the same driver. Storage autoscaling, Multi-AZ and a larger class need no change at all.
