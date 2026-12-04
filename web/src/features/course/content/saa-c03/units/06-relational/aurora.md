**Aurora** is AWS's own engine, compatible with **MySQL** and **PostgreSQL**. The SQL is the same; what changes is the storage underneath. Instead of one disk per instance, all instances of an Aurora **DB cluster** share one **cluster volume** that is spread over three Availability Zones. Most Aurora answers on the exam follow from that design.

## Shared storage

- The volume keeps **six copies** of the data, two in each of **three Availability Zones**. It survives the loss of a whole zone without losing data.
- It **grows and shrinks** by itself, up to **256 TiB** on recent versions (older material says 64 or 128 TiB). There is no storage size to choose and no storage autoscaling to set.
- Replicas read the same volume, so **replica lag is small**, usually under 100 milliseconds.
- Backups are continuous: point-in-time restore works to any second of the retention period (1 to 35 days).

## Aurora Replicas and failover

A cluster has one **writer** and up to **15 Aurora Replicas**.

- Replicas serve reads **and** are failover targets. Aurora doesn't need a separate standby: a replica in another zone gives you Multi-AZ.
- With a replica, failover typically takes **under 60 seconds**, often under 30. Each replica has a **priority tier** (0 to 15); Aurora promotes the one with the best tier.
- With no replica, Aurora recreates the writer, which typically takes under 10 minutes.
- **Aurora Auto Scaling** adds and removes replicas to follow CPU or connections. Plain RDS can't scale its read replicas automatically.

**Trap:** in RDS for MySQL, a read replica and a Multi-AZ standby are different things. In Aurora, one Aurora Replica in another zone is both.

## Endpoints

| Endpoint | Points to | Use it for |
|---|---|---|
| **Cluster** (writer) endpoint | The current writer | All writes. It follows the writer after a failover |
| **Reader** endpoint | The replicas, balancing connections | Reads that can be slightly behind |
| **Custom** endpoint | A set of instances you choose | Sending reports to large replicas, for example |
| **Instance** endpoint | One instance | Rarely: diagnosis or fine control |

**Trap:** a question that says "reports slow down the other read traffic" in Aurora is answered with a **custom endpoint** on a few replicas set aside for reports, not with a second cluster.

## Aurora Global Database

A **global database** has a primary cluster in one Region and up to **10 secondary Regions** (older material says 5). Each secondary can have up to 16 read-only instances.

- Replication is done by the storage layer and typically takes **under a second**.
- Secondaries serve **local reads** to users far from the primary.
- **Switchover** moves the primary to another Region on purpose, with no data loss. **Failover** promotes a secondary when the primary Region is down, and may lose the last second or so of writes.
- **Write forwarding** lets an application in a secondary Region send writes, which Aurora forwards to the primary.

**Trap:** for an Aurora database that needs disaster recovery in another Region with an RPO of about a second and a short RTO, choose Global Database, not a cross-Region read replica and not snapshot copies.

## Cloning and Backtrack

- **Cloning** creates a new cluster that shares the source's storage pages and copies only what changes (**copy-on-write**). It is fast, costs almost nothing at first, and fits "give the test team a copy of production every morning". Same Region only.
- **Backtrack** (Aurora **MySQL** only) rewinds the *same* cluster to an earlier time, in minutes, without a restore. The window is at most **72 hours**, and it must be turned on when the cluster is created or restored.

| Need | Choose |
|---|---|
| Undo a bad `DELETE` from 20 minutes ago, Aurora MySQL, fast | Backtrack |
| A copy of production for testing | Clone |
| Recover to a point 10 days ago | Point-in-time restore (new cluster) |
| Reads close to users on three continents | Global Database |

## Aurora or RDS?

Choose Aurora when the question stresses high availability across zones with fast failover, many read replicas with little lag, storage that grows by itself, or cross-Region replication in about a second. Choose RDS when the engine is **Oracle**, **SQL Server**, **Db2** or **MariaDB**, when you need a specific community engine version or extension, or when the workload is small and steady and the cheapest option wins.
