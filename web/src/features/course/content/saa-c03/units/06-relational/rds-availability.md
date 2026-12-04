Amazon RDS runs MySQL, PostgreSQL, MariaDB, Oracle, SQL Server and Db2 for you: AWS patches the engine, takes backups and replaces failed hardware. Three features look alike on the exam because they all add a second copy of the data: **Multi-AZ DB instance**, **Multi-AZ DB cluster** and **read replicas**. The first question to ask is always: is the copy there to survive a failure, or to serve more reads?

## Multi-AZ DB instance: one standby you can't read

A **Multi-AZ DB instance** deployment keeps a **standby** in a second Availability Zone. Every write is copied to it **synchronously**, so a committed transaction exists in both zones.

- The standby **serves no traffic**. You can't read from it.
- On a failure, RDS **fails over** by pointing the database's DNS name at the standby. It typically takes **60 to 120 seconds**. The application keeps the same endpoint and only needs to reconnect.
- Failover also happens during some maintenance, and when you reboot "with failover".
- It doubles the instance cost, and buys availability, not speed.

## Multi-AZ DB cluster: two standbys you can read

A **Multi-AZ DB cluster** deployment (MySQL and PostgreSQL only) has a **writer** and **two reader instances**, each in a different zone. It is not Aurora: each instance has its own local storage.

- Replication is **semisynchronous**: a write is committed when at least one reader has it.
- The readers **serve read traffic** through a reader endpoint.
- Failover is usually faster than with a single standby, and write latency is lower.
- It works only on certain instance classes.

**Trap:** older material says "a Multi-AZ standby can't serve reads" without saying which kind. That is true for a Multi-AZ DB *instance*. A Multi-AZ DB *cluster* has two standbys that do serve reads.

## Read replicas: copies for reads

A **read replica** is a separate DB instance that copies the source **asynchronously**.

- Up to **15 read replicas** per source for MySQL, MariaDB and PostgreSQL (older material says 5). Other engines have their own limits.
- A replica can be in the same zone, another zone or **another Region**. A cross-Region replica is also a cheap disaster-recovery copy.
- A replica has **its own endpoint**. The application must send reads to it; RDS doesn't split traffic for you.
- Because replication is asynchronous, a replica can **lag**. A read right after a write may not see it.
- You can **promote** a replica to a standalone database. That is a manual step, and it breaks replication for good. It is how you fail over to another Region.
- A replica can itself be a Multi-AZ deployment, so it survives a zone failure too.
- Replication traffic inside one Region is free. Across Regions, you pay for data transfer.

**Trap:** a read replica is **not** an automatic failover target for its source. If the question asks for automatic failover with no data loss, the answer is Multi-AZ, not a replica.

## Side by side

| | Multi-AZ DB instance | Multi-AZ DB cluster | Read replica |
|---|---|---|---|
| Purpose | Availability | Availability and some reads | Read scaling, DR in another Region |
| Replication | Synchronous | Semisynchronous | Asynchronous |
| Readable copies | None | Two | Up to 15 |
| Failover | Automatic | Automatic | Manual promotion |
| Other Region | No | No | Yes |

## Reading the question

- "Survive the loss of an Availability Zone with no manual step": **Multi-AZ**.
- "Reports slow down the main database": a **read replica** for the reports.
- "Disaster recovery in another Region, RPO of minutes": a **cross-Region read replica**, promoted when needed. (Aurora Global Database does this better for Aurora: next lessons.)
- "Highly available and readable standbys, MySQL or PostgreSQL, not Aurora": a **Multi-AZ DB cluster**.

**Trap:** a database with a read replica, or a read replica itself, **can't be stopped**. Stopping an RDS instance to save money works only for instances outside replication, and RDS starts it again after **7 days**.

```tryit
{
  "title": "Multi-AZ and a read replica",
  "href": "/rds/databases/create",
  "steps": [
    "Choose **PostgreSQL**. Under **Settings**, set **Identifier** to `course-db` and **Master user** to `course`.",
    "Under **Size**, check **Multi-AZ**. Under **Protection**, set **Keep backups (days)** to `7`. Press **Create database**.",
    "Open `course-db`: **Configuration** shows **Multi-AZ** On and **Backups** kept 7 days.",
    {
      "text": "Create a read replica with the AWS CLI (set up as in unit 0):",
      "code": "aws rds create-db-instance-read-replica \\\n  --db-instance-identifier course-db-replica \\\n  --source-db-instance-identifier course-db"
    },
    "Reload `course-db`: it lists `course-db-replica` under **Replicas**. Open the replica: it shows **Replica of** `course-db` and has an endpoint of its own.",
    "On either page, **Stop** is greyed out: a replica, or a database that has one, can't be stopped."
  ],
  "note": "The emulator records Multi-AZ but runs no standby, so there is nothing to fail over. The replica is real: it sees the source's data. On AWS, each instance is billed while it runs."
}
```
