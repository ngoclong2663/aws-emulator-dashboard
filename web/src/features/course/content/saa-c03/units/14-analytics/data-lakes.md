A **data lake** keeps raw and processed data in S3, in open formats, and lets many tools query the same files. Three services turn a bucket into a lake: **Glue** describes and transforms the data, **Lake Formation** controls who may see it, and **Athena** queries it with SQL.

## The shape of a lake on AWS

| Step | Service | What it does |
|---|---|---|
| Store | S3 | Raw, cleaned and curated zones, often as prefixes or buckets |
| Describe | Glue Data Catalog, crawlers | Tables, columns and partitions for the files |
| Transform | Glue ETL jobs | Clean, join and convert data, for example CSV to Parquet |
| Govern | Lake Formation | Permissions on databases, tables, columns, rows and cells |
| Query | Athena, Redshift Spectrum, EMR | SQL or Spark over the same files |
| Visualize | AWS Quick (Quick Sight) | Dashboards (lesson 3) |

## AWS Glue

**Glue** is a serverless data integration service.

- The **Data Catalog** is a central metadata store: databases, tables, schemas and partitions that point at data in S3 and elsewhere. Athena, EMR, Redshift Spectrum and Lake Formation all read it.
- A **crawler** scans a data store, infers the schema and partitions, and creates or updates tables in the catalog. Run it on a schedule or after new data lands.
- **ETL jobs** run Apache Spark (or Python shell) code without servers to manage. You pay per second for the capacity a job uses. **Job bookmarks** remember what was already processed, so a scheduled job only handles new data. **Glue Studio** builds jobs visually; **streaming ETL** reads from Kinesis Data Streams or Kafka.
- **Glue Data Quality** checks data against rules; **sensitive data detection** finds PII in jobs.

Glue's Ray jobs stopped accepting new customers in April 2026; Spark and Python shell jobs aren't affected.

**Trap:** "Discover the schema of new files in S3 and make them queryable with the least effort" is a Glue **crawler** feeding the Data Catalog, then Athena. Writing table definitions by hand works, but it isn't the least effort.

## AWS Lake Formation

**Lake Formation** centralizes permissions for data in the lake. It builds on the Glue Data Catalog.

- You grant and revoke access with database-style permissions down to **columns**, **rows** and **cells**, instead of writing S3 bucket policies and IAM policies for every team.
- **LF-Tags** grant access by tag (for example `classification=confidential`), which scales to thousands of tables.
- Athena, Redshift Spectrum, EMR and Glue enforce these permissions when they read catalog tables.
- **Cross-account sharing** of catalog tables, so one central governance account can serve many consumer accounts.

**Trap:** "Analysts in one team may see only some columns, and analysts in another team only the rows for their country, across Athena and Redshift Spectrum" is Lake Formation fine-grained permissions. S3 bucket policies work on objects, not on columns or rows.

## Amazon Athena

**Athena** runs SQL queries directly on files in S3. There's no server or cluster to manage.

- **Pricing:** by data scanned (an example rate is $5 per TB, with a 10 MB minimum per query), or reserved capacity in DPUs for steady workloads. Failed queries and DDL statements aren't charged.
- **Cutting cost and time:** store data in a **columnar** format (Parquet or ORC), **compress** it, and **partition** it (for example by date) so queries read only the needed partitions and columns. AWS says this can save up to 90% per query. A `CREATE TABLE AS SELECT` query or a Glue job converts existing data.
- **Federated query** uses Lambda-based connectors to query DynamoDB, relational databases and other sources alongside S3.
- **Workgroups** separate teams and can cap the data a query may scan.
- Athena also runs Apache Spark notebooks for code that SQL doesn't fit.

Typical uses: ad hoc analysis of logs (CloudTrail, VPC Flow Logs, ELB and CloudFront logs in S3), one-off investigations, and queries behind dashboards.

**Trap:** "Query data in S3 occasionally with SQL, no infrastructure, pay per query" is Athena. Loading the data into Redshift first adds a cluster and a copy that the question didn't ask for.

**Trap:** "Athena queries on CSV logs are slow and expensive" is solved by converting to Parquet and partitioning, not by a bigger service.
