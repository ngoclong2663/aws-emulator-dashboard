When SQL over files isn't enough, three services take over: **EMR** for big data frameworks you control, **Redshift** for a data warehouse with fast, repeated queries, and **OpenSearch Service** for search and log analytics.

## Amazon EMR

**EMR** runs open-source big data frameworks (Apache Spark, Hive, Presto/Trino, HBase, Flink and more) without you installing and tuning them.

| Deployment | You manage | Choose it when |
|---|---|---|
| **EMR on EC2** | Clusters of instances | Full control of the frameworks, instance types and configuration |
| **EMR on EKS** | An EKS cluster you already run | Spark jobs alongside other containers |
| **EMR Serverless** | Nothing: you submit jobs | Spark or Hive jobs without sizing a cluster |

On EC2, a cluster has a **primary** node (coordination), **core** nodes (run tasks and hold HDFS data) and optional **task** nodes (run tasks only). Task nodes hold no data, so they're the safe place for **Spot Instances**. Data usually lives in S3 (through EMRFS), so a **transient cluster** can start, process a batch and shut down, and you stop paying.

**Trap:** "A nightly Spark job on a large cluster, at the lowest cost" is a transient EMR cluster, with Spot task nodes and data in S3. A cluster left running all day pays for idle hours.

**Trap:** "Move existing Hadoop or Spark jobs from on-premises with few changes" is EMR. Glue also runs Spark, but EMR keeps the frameworks and their configuration.

## Amazon Redshift

**Redshift** is a petabyte-scale, columnar **data warehouse** for analytics (OLAP). It runs SQL across many nodes in parallel and works with BI tools.

- **Provisioned clusters** (RA3 nodes) separate compute from **managed storage** in S3, so storage grows without adding nodes. **Redshift Serverless** scales capacity by itself and bills only while queries run, which suits spiky or unpredictable use.
- **Loading:** `COPY` loads from S3 in parallel. **Zero-ETL integrations** replicate data from Aurora, RDS and DynamoDB into Redshift within seconds, without pipelines to build.
- **Redshift Spectrum** queries data in S3 from Redshift without loading it, so a warehouse table can be joined with lake data.
- **Data sharing** gives other clusters, workgroups or accounts live, read-only access to data without copying it.
- **Concurrency scaling** adds capacity for bursts of queries.
- Snapshots go to S3 and can be copied to another Region for disaster recovery.

**Trap:** Redshift is for analytics, not for an application's transactions. "Thousands of small reads and writes per second for an order system" is RDS, Aurora or DynamoDB (units 6 and 7).

**Trap:** "Complex SQL reports run many times a day over terabytes, with consistent fast results" leans to Redshift. "Occasional queries on files in S3" leans to Athena.

## Amazon OpenSearch Service

**OpenSearch Service** runs managed OpenSearch clusters (and legacy Elasticsearch up to 7.10) for **full-text search**, **log analytics** and real-time monitoring, with **OpenSearch Dashboards** to explore the data.

- A **domain** is a cluster: instance types, counts and storage that you choose. Spread it over two or three Availability Zones (**Multi-AZ**), with dedicated master nodes for stability.
- **Storage tiers:** hot storage on the nodes, **UltraWarm** (read-only, backed by S3) and **cold storage** for older indexes at lower cost.
- **OpenSearch Serverless** creates collections without clusters to size; capacity is measured in OpenSearch Compute Units.
- **OpenSearch Ingestion** is a managed pipeline that receives, filters and loads logs, traces and metrics.
- Security: VPC access, IAM, fine-grained access down to documents and fields, encryption at rest and between nodes.

Typical designs: application logs from CloudWatch Logs or Amazon Data Firehose into OpenSearch for search and dashboards; a product catalogue in DynamoDB copied to OpenSearch so users can search it by keyword.

**Trap:** "Search a catalogue by keyword, with relevance ranking and partial matches" is OpenSearch Service. DynamoDB and RDS aren't built for full-text search.

*None of these services runs in the emulator: this unit is theory only.*
