Task 3.3 asks you to pick the database for an access pattern. The fastest route is to classify the data and the queries, then check the operational words in the question: "serverless", "fewest code changes", "lowest cost", "global".

## Start from the access pattern

| The question describes | Choose |
|---|---|
| Joins, ad hoc SQL, transactions across many tables, reporting on the same data | **RDS** or **Aurora** (unit 6) |
| Lookups by key at any scale, single-digit millisecond latency, no servers | **DynamoDB** |
| The same reads repeated, microseconds, data already in DynamoDB | **DynamoDB with DAX** |
| The same reads repeated, microseconds, data in a relational database | **ElastiCache** in front of it |
| MongoDB application to migrate with few code changes | **DocumentDB** |
| Relationships many hops deep: fraud rings, recommendations, social graphs | **Neptune** |
| Cassandra application to move off self-managed nodes | **Keyspaces** |
| Full-text search, log analytics | **OpenSearch Service** |
| Analytics over terabytes, columnar SQL | **Redshift** (unit 14) |

## Then the operational requirement

| Requirement | DynamoDB answer | Relational answer |
|---|---|---|
| Survive a zone failure | Built in | Multi-AZ, or Aurora with a replica |
| Active in several Regions, writes everywhere | **Global tables** | Aurora Global Database has one writer Region (write forwarding helps) |
| Zero data loss across Regions | Global tables with **multi-Region strong consistency** | Aurora Global Database replicates asynchronously, typically within a second |
| Restore to a second in the last weeks | PITR (1 to 35 days) | Automated backups (up to 35 days) |
| Keep backups for years | AWS Backup | Manual snapshots or AWS Backup |
| Unpredictable traffic, no capacity planning | **On-demand** mode | Aurora Serverless |
| Steady traffic, lowest cost | Provisioned with reserved capacity | Reserved instances or Database Savings Plans |
| React to every change | **Streams** with Lambda | Engine features or change data capture with DMS |
| Delete old data automatically | **TTL** | A scheduled job |

## Reading the traps

- **"Without managing servers" doesn't mean DynamoDB every time.** Aurora Serverless, Keyspaces and DocumentDB serverless instances need no server management either. Check what the data looks like first.
- **DynamoDB can't join.** If the question needs flexible queries across many entities, or reports nobody planned, choose a relational database.
- **"Fewest code changes" follows the existing engine.** MongoDB to DocumentDB, Cassandra to Keyspaces, MySQL to RDS for MySQL or Aurora MySQL.
- **Large objects go to S3.** A DynamoDB item stops at 400 KB; a row with a large BLOB slows a relational database. Store the object in S3 and keep its key in the database.
- **A cache isn't the system of record.** When the question needs durable records, keep a database behind the cache.

## Two quick checks

1. Can every query in the question be answered with a key or an index? If yes, DynamoDB fits; if not, look at relational or a specialised engine.
2. Does the question name an existing engine? Then the answer is usually its managed twin.

Next: the unit's quiz, then this unit's lab, *A table with a steady load, priced both ways*.
