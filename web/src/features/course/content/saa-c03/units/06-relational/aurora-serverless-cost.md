A provisioned database is sized for its peak and paid for every hour, busy or idle. This lesson covers the two ways out: capacity that follows the load (**Aurora Serverless**), and discounts or pauses for capacity that doesn't need to follow it. Task 4.3 asks for the cheapest database that still meets the requirement, so read the load pattern in the question first.

## Aurora Serverless

AWS's documentation now calls it simply **Aurora Serverless**. Older material says "Aurora Serverless v2", and describes **v1**, which is deprecated: ignore v1 rules such as "no replicas" or "one zone only".

- Capacity is measured in **Aurora capacity units (ACUs)**. One ACU is about **2 GiB** of memory with matching CPU and network.
- You set a **minimum** and **maximum** per cluster. Each serverless instance scales between them, in steps as small as **0.5 ACU**, without dropping connections.
- The range is **0 to 256 ACUs** on recent versions, and **0 to 384** on the newest platform version. Older material says 0.5 to 128.
- A minimum of **0 ACUs** turns on **auto-pause**: after a set idle time (5 minutes to 1 day) with no user connections, the instance pauses and its compute charge stops. Storage is still billed.
- The first connection wakes it. That takes about **15 seconds**, or 30 seconds or more after a day asleep, so clients need a longer connect timeout and a retry.
- A serverless cluster can have up to **15 readers** in three zones, so it can be Multi-AZ. Readers in promotion tiers 0 and 1 keep at least the writer's size, ready for a failover.
- One cluster can **mix** provisioned and serverless instances: for example, a large provisioned writer with serverless readers for spiky reports.

**Trap:** an RDS Proxy keeps a connection open to each instance, so a cluster behind a proxy **never auto-pauses**. The writer of a global database's primary cluster doesn't pause either.

| Load pattern | Cheapest fit |
|---|---|
| Steady, predictable, 24/7 | Provisioned instances, with a discount commitment |
| Spiky, or unknown for a new app | Aurora Serverless |
| Idle for hours, used now and then, a 15-second wait is fine | Aurora Serverless with a minimum of 0 ACUs |
| Steady base, spiky reads | Provisioned writer, serverless readers |

## Aurora storage: Standard or I/O-Optimized

Aurora bills storage per GB-month, plus I/O requests under the **Standard** configuration.

- **Aurora I/O-Optimized** charges no I/O at all, for a higher instance and storage price. It pays off when I/O is about **25% or more** of the database bill.
- You can switch from Standard to I/O-Optimized **once every 30 days**, and back at any time.

**Trap:** "the Aurora bill is mostly I/O charges and they are unpredictable" asks for I/O-Optimized, not a larger instance or a cache.

## Paying less for steady capacity

| Option | What it is |
|---|---|
| **Reserved DB instances** | A 1- or 3-year commitment to a DB instance class family in a Region, for RDS and Aurora |
| **Database Savings Plans** | A 1-year commitment in dollars per hour, applied across Aurora, RDS, DynamoDB and other database services, whatever the engine, size or Region (announced December 2025) |
| **Graviton instance classes** | `db.m7g`, `db.r7g` and others: better price performance than the x86 equivalent for most workloads |
| **Stopping an instance** | No instance-hour charge while stopped. RDS starts it again after **7 days**. Storage and backups are still billed |
| **Right-sizing** | A smaller class when CPU and memory are low most of the time. Compute Optimizer gives recommendations for RDS too |

Older material lists only Reserved Instances for databases. Database Savings Plans are newer and more flexible: they follow a workload that moves from one engine or Region to another.

**Trap:** stopping is for development and test databases. A production database that is idle at night but must answer within seconds is a case for Aurora Serverless, not a scheduled stop: starting a stopped instance can take minutes.

## Other cost levers

- **Read replicas cost a full instance each.** If the reads repeat, a cache in front (next lesson) is often cheaper than another replica.
- **Multi-AZ doubles the instance cost.** For a test database, single-AZ is usually the right answer; for production, it rarely is.
- **Backup storage** is free up to the total provisioned database storage of the account in that Region. Long retention of manual snapshots adds up.
- **Cross-Region replicas and snapshot copies** add data transfer charges.
