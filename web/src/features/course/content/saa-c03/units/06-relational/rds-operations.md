Most RDS questions that aren't about availability are about four things: storage that runs out, data that must be recovered, too many connections, and passwords in code. Each has a managed answer that beats a script you would write yourself.

## Storage autoscaling

With **storage autoscaling** on, RDS grows the volume when free space runs low. You set a **maximum storage threshold**, which caps the cost.

- It starts when free space is **10% or less for at least 5 minutes**. It changes the storage at most **4 times in 24 hours**, so a huge data load can still fill the disk.
- Each step adds the largest of **10 GiB**, **10%** of the current size, or the growth predicted for the next 7 hours.
- Storage **never shrinks**. To get a smaller volume, you move the data to a new instance.

**Trap:** "the database ran out of space at night" is answered with storage autoscaling, not a CloudWatch alarm that pages someone, and not a Lambda function that calls `ModifyDBInstance`.

## Backups, point-in-time restore and snapshots

| | Automated backups | Manual snapshots |
|---|---|---|
| Taken | Daily, in the backup window, plus transaction logs | When you ask |
| Kept | **0 to 35 days** (0 turns them off) | Until you delete them |
| Restore to | Any second in the retention period (**point-in-time restore**) | The moment of the snapshot |
| After the instance is deleted | Deleted, unless you choose to keep them | Kept |

- RDS uploads transaction logs about **every 5 minutes**, so the latest restorable time is usually a few minutes ago.
- Every restore creates a **new DB instance** with a new endpoint. It never overwrites the old one. Point the application at the new one.
- To keep a backup for years (compliance), take manual snapshots or use **AWS Backup** with a long retention. Automated backups stop at 35 days.
- Snapshots can be **copied to another Region** or **shared with another account**, for disaster recovery.

**Trap:** "restore the database to 10:42 this morning" is point-in-time restore, and the result is a new instance. No option overwrites the running database in place. (Aurora MySQL's Backtrack does rewind in place: next lesson.)

## Encryption

Encryption at rest uses a KMS key and covers the storage, logs, backups, snapshots and read replicas.

- It is chosen **when the instance is created**. You can't turn it on later, and you can't turn it off.
- To encrypt an existing unencrypted database: take a snapshot, **copy the snapshot with encryption on**, and restore the copy. (A blue/green deployment can do it too.)
- A replica has the same encryption state as its source. A cross-Region replica or snapshot copy needs a KMS key in the destination Region.
- In transit, use TLS. You can make the engine refuse connections without it, for example `rds.force_ssl` on PostgreSQL.

## RDS Proxy

**RDS Proxy** sits between the application and the database and keeps a **pool of connections** open. Many short-lived clients share a few database connections.

- It fits **Lambda** best: thousands of concurrent invocations would otherwise open thousands of connections and exhaust the database's memory.
- During a failover it keeps the application's connections open and connects them to the standby. Failover looks shorter to the application.
- It reads database credentials from **Secrets Manager**, and can require **IAM authentication** from clients.
- It runs only inside a VPC and is never publicly accessible.

**Trap:** "too many connections" from Lambda is fixed with RDS Proxy, not with a bigger instance class or a read replica.

## IAM database authentication

With **IAM database authentication** (MySQL, MariaDB, PostgreSQL), the application asks RDS for an **authentication token** signed with its IAM role and uses it as the password.

- A token is valid for **15 minutes**. The connection must use TLS.
- No password is stored in code or in the application's configuration. Access is granted and removed in IAM.
- The database instance needs some extra memory for it, so check the class has room.

The other option is a password in **Secrets Manager**, which can **rotate** it automatically. RDS can also manage the master user's password in Secrets Manager for you.

| Need | Choose |
|---|---|
| No database password at all, access controlled in IAM | IAM database authentication |
| A password, rotated automatically | Secrets Manager |
| Lambda opens too many connections | RDS Proxy |
| Storage keeps filling up | Storage autoscaling with a maximum |
| Undo a bad change from an hour ago | Point-in-time restore |
| Keep a copy for seven years | Manual snapshots or AWS Backup |
