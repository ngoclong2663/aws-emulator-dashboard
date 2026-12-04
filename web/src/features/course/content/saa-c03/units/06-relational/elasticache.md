**ElastiCache** keeps data in memory, so a read takes well under a millisecond instead of the several milliseconds a database query takes. A cache takes repeated reads off a database, which is often cheaper than more replicas or a larger instance. It also stores **sessions**, counters and leaderboards. It runs three engines: **Valkey**, **Redis OSS** and **Memcached**.

## Choosing an engine

| | Valkey / Redis OSS | Memcached |
|---|---|---|
| Data types | Strings, hashes, lists, sets, **sorted sets**, streams, geospatial | Strings only |
| Replication and automatic failover | Yes | No |
| Backups and restore | Yes | Serverless caches only |
| Pub/sub | Yes | No |
| Fits | Almost everything, and anything that must survive a node failure | The simplest cache, **multithreaded**, scaled out across nodes, where losing a node's data is fine |

**Valkey** is an open-source fork of Redis OSS, compatible with it. ElastiCache for Valkey costs less than Redis OSS: **33% less** for serverless and **20% less** for node-based caches. Older material mentions only "Redis" and "Memcached". For a new cache, Valkey gives the same features for less.

**Trap:** "leaderboard", "sorted", "pub/sub", "replication" or "must survive a node failure" rule out Memcached. "Multithreaded" and "simplest" point to it.

## Serverless or node-based

A **serverless cache** has no nodes to size. You give a name, an engine and the subnets; it scales by itself.

- It replicates across Availability Zones, offers a **99.99%** availability SLA and accepts only **TLS** connections.
- You pay for data stored (GB-hours) and for **ElastiCache Processing Units (ECPUs)**: roughly one ECPU per kilobyte of a simple read or write.

A **node-based cache** is a set of nodes of a type you choose (`cache.r7g.large`, for example).

- A Valkey or Redis OSS **replication group** has a primary and up to **5 replicas** per shard.
- With **cluster mode** on, the keys are spread over several **shards**, so writes and memory scale out, not only reads.
- **Multi-AZ** with **automatic failover** promotes a replica if the primary fails. The primary endpoint keeps its name, so the application reconnects to the same address.
- It costs less than serverless for a large, steady load, and gives full control of the engine version and parameters.

**Global Datastore** copies a node-based Valkey or Redis OSS cache to other Regions asynchronously, for local reads and Regional disaster recovery.

## Caching patterns

| Pattern | How it works | Good | Bad |
|---|---|---|---|
| **Lazy loading** (cache-aside) | Read the cache; on a miss, read the database and write the result to the cache | Only data that is read gets cached; a failed node only means more misses | The first read is slow; data can be **stale** |
| **Write-through** | Every database write also updates the cache | The cache is never stale | Most cached data may never be read; a new node starts empty |
| **TTL** | Each key expires after a set number of seconds | Limits staleness and clears unused keys | A key can still be stale until it expires |

The usual answer is **lazy loading plus a TTL**, with write-through for data that must be fresh. All three are written in the application: ElastiCache doesn't read the database by itself.

**Trap:** caching needs application changes. If the question says "without changing the application code", ElastiCache isn't the answer. A read replica needs only a new endpoint for reads. For DynamoDB, **DAX** is a cache that the SDK talks to like DynamoDB itself (unit 7).

## Sessions

Keeping user sessions in the web server's memory breaks when the load balancer sends a user to another server, or when Auto Scaling removes one. Store sessions in **ElastiCache** (or DynamoDB) instead: the web tier becomes stateless and any instance can serve any user.

## Security

- Put the cache in **private subnets**. Its security group allows the cache port (`6379` for Valkey and Redis OSS) only from the application's security group.
- Turn on **encryption in transit** (TLS) and **at rest**.
- Valkey and Redis OSS can require an **AUTH token** or, better, **users and user groups** that limit commands and keys per user.

```tryit
{
  "title": "A cache with a replica and automatic failover",
  "href": "/elasticache/caches",
  "steps": [
    {
      "text": "Create a Valkey replication group with two nodes, with the AWS CLI set up as in unit 0:",
      "code": "aws elasticache create-replication-group \\\n  --replication-group-id course-cache \\\n  --replication-group-description course \\\n  --engine valkey --cache-node-type cache.t3.micro \\\n  --num-cache-clusters 2 \\\n  --automatic-failover-enabled --multi-az-enabled"
    },
    "Reload **Caches**: `course-cache` is a **Replication group** with **2 nodes**. Open it.",
    "The **Nodes** table shows one **Primary** and one **Replica**. The summary has a **Primary endpoint** for writes and a **Reader endpoint** for reads. **Configuration** shows **Automatic failover** and **Multi-AZ** on.",
    {
      "text": "Force a failover. The first command prints the group's node group ID (`0001` on AWS); pass it to the second:",
      "code": "aws elasticache describe-replication-groups --replication-group-id course-cache \\\n  --query 'ReplicationGroups[0].NodeGroups[0].NodeGroupId'\naws elasticache test-failover --replication-group-id course-cache --node-group-id 0001"
    },
    "Reload the page: the roles have swapped."
  ],
  "note": "The console pages are read-only: caches are created by the AWS CLI or Terraform. In the emulator the primary endpoint's address changes after a failover; on AWS it stays the same, which is why applications should always use it."
}
```
