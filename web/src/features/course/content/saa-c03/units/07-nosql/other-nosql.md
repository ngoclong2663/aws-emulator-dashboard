DynamoDB isn't the only NoSQL service. AWS runs managed versions of three popular open data models: documents (**DocumentDB**), graphs (**Neptune**) and wide columns (**Keyspaces**). On the exam they usually appear in a migration story: "the company runs MongoDB, a graph database or Cassandra on premises and wants a managed service with the fewest code changes".

## Amazon DocumentDB: MongoDB-compatible documents

**DocumentDB** stores JSON documents and answers the **MongoDB** API, so existing MongoDB drivers and most application code keep working.

- Its design follows Aurora: a cluster of instances over shared storage that keeps **six copies across three Availability Zones**.
- Storage grows by itself, in 10 GB steps, up to 256 TiB from engine version 8.0 (128 TiB on earlier versions; older material says 64 TiB).
- Up to **15 replicas** serve reads and are failover targets.
- **Elastic clusters** shard the data to scale writes and storage beyond one writer. **Serverless** instances scale capacity with the load. **Global clusters** replicate to other Regions.
- Backups allow point-in-time restore over up to 35 days.

**Trap:** "migrate a MongoDB workload with minimal code changes" is DocumentDB. DynamoDB stores JSON-like items too, but its API is different, so the code would change.

## Amazon Neptune: graphs

**Neptune** stores **graphs**: entities (vertices) and the relationships between them (edges). It answers queries that follow relationships several hops deep, which are slow and complex as SQL joins.

- Query languages: **Gremlin** and **openCypher** for property graphs, **SPARQL** for RDF.
- Like Aurora, it has shared storage in three zones and up to 15 read replicas.
- **Neptune Analytics** runs graph algorithms over large graphs in memory.

Typical cases: **fraud detection** (accounts that share cards, devices or addresses), **recommendations** ("people who bought this also bought"), **social networks** and **knowledge graphs**.

**Trap:** "friends of friends", "relationships", "connections between entities" or "fraud rings" point to Neptune.

## Amazon Keyspaces: Cassandra-compatible

**Keyspaces** answers **Cassandra Query Language (CQL)** with the same Cassandra drivers, so Cassandra applications move without code changes.

- It is **serverless**: no nodes or clusters. Tables scale with traffic, in **on-demand** or **provisioned** capacity mode.
- It can replicate keyspaces to other Regions.

**Trap:** "the company runs Apache Cassandra on EC2 and wants to stop managing nodes" is Keyspaces, not DynamoDB (code changes) and not Cassandra on larger instances (still managed by the team).

## Time series

Time series data (sensor readings, metrics) arrives in time order and is queried by time range. AWS's **Timestream for LiveAnalytics** closed to new customers in **June 2025**; AWS now points new workloads to **Timestream for InfluxDB**, a managed InfluxDB. Older material presents LiveAnalytics as the default time series answer. Timestream isn't in this course's list of exam services, so treat it as background.

## The models side by side

| Model | Service | Query style | Fits |
|---|---|---|---|
| Key-value and document | **DynamoDB** | By key, AWS API or PartiQL | Any scale, predictable access patterns, serverless |
| Document | **DocumentDB** | MongoDB API | MongoDB workloads, flexible queries on JSON |
| Graph | **Neptune** | Gremlin, openCypher, SPARQL | Highly connected data |
| Wide column | **Keyspaces** | CQL | Cassandra workloads |
| In-memory key-value | **ElastiCache** | Valkey, Redis OSS, Memcached | Caching, sessions, leaderboards (unit 6) |
| Search | **OpenSearch Service** | Full-text search | Searching text, log analytics |

**Trap:** an option that says "migrate the MongoDB, Cassandra or graph workload to DynamoDB" for a question that asks for the fewest code changes is wrong, however serverless DynamoDB may be.
