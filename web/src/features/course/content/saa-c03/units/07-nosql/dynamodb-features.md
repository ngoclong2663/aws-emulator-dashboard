Around the core table, DynamoDB has a set of features that the exam names by their effect: "microsecond reads", "react to every change", "delete old items automatically", "restore to any second", "active in several Regions". Each maps to one feature.

## DAX: a cache made for DynamoDB

**DynamoDB Accelerator (DAX)** is an in-memory cache that sits in front of a table and speaks the DynamoDB API. Reads drop from milliseconds to **microseconds**.

- The application switches to the DAX client; its calls stay the same. That is the difference from ElastiCache, where the application writes its own caching logic.
- DAX is **write-through**: writes go through DAX to the table and update the cache.
- It caches **eventually consistent** reads only. **Strongly consistent** and transactional reads pass through to the table uncached.
- A cluster has a primary node and up to 10 read replicas; AWS recommends at least three nodes in different zones for production. It runs in your VPC.

**Trap:** DAX helps read-heavy workloads that read the same items again and again. It doesn't help write-heavy tables, and it doesn't help an application that needs strongly consistent reads.

## Streams: react to changes

**DynamoDB Streams** records every change to a table's items, in order per item, for **24 hours**.

- The **view type** chooses what each record holds: keys only, the new image, the old image, or both.
- A **Lambda** function can read the stream: to update an aggregate, send a notification, copy changes to another store, or audit.
- At most **two** readers should read the same shard at once. For more consumers, have Lambda fan out, or use **Kinesis Data Streams for DynamoDB**, which keeps records longer and serves more consumers.

**Trap:** "send a welcome email whenever a user signs up, without changing the sign-up code" is DynamoDB Streams with Lambda, not a scheduled Scan.

## TTL: expire items for free

With **Time to Live**, you name an attribute that holds an expiry time in **epoch seconds** (a Number). DynamoDB deletes items after that time.

- Deletion is free: it uses no write capacity.
- It isn't immediate: items are usually deleted **within a few days** of expiring. Filter out expired items in reads if that matters.
- TTL deletions appear in the stream, marked as made by the service, so a Lambda function can archive them to S3.

Sessions, temporary tokens and old events are typical TTL cases.

## Backups and restore

| | Point-in-time recovery (PITR) | On-demand backup |
|---|---|---|
| What | Continuous backup | A full backup when you ask |
| Restore to | Any second in the last **1 to 35 days** (you choose the period) | That moment |
| Kept | For the period you set | Until you delete it |
| Effect on the table | None: no capacity used | None |

- Every restore creates a **new table**. Settings such as auto scaling, alarms and IAM policies must be set again on it.
- **AWS Backup** can manage DynamoDB backups with schedules, long retention, and copies to other Regions or accounts.
- **Export to S3** writes the table's data from PITR to S3 without using read capacity, for analytics with Athena.

## Global tables

A **global table** is a set of replica tables in several Regions. The application reads and writes its nearest replica.

| | Multi-Region eventual consistency (default) | Multi-Region strong consistency |
|---|---|---|
| Regions | Any number | Exactly **3**: three replicas, or two replicas and a witness |
| Replication | Asynchronous, usually under a second | Synchronous |
| Conflicts | Last writer wins | Prevented: a conflicting write fails |
| RPO | Up to the replication lag | **Zero** |
| Write latency | Local | Higher: a write waits for another Region |
| Limits | Few | No TTL, no LSIs, no transactions; created from an empty table |

- Global tables give a **99.999%** availability SLA, against 99.99% for a single-Region table.
- Older material describes only last-writer-wins replication. Multi-Region strong consistency is newer (generally available since June 2025): choose it when the question demands **zero data loss** in a Regional failure and can accept slower writes.

**Trap:** global tables are DynamoDB's answer for "active-active in several Regions" and "local reads and writes for users worldwide". A cross-Region backup copy restores, it doesn't serve traffic.
