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

```tryit
{
  "title": "Query a CSV in S3, then make the same query scan 100 times less",
  "href": "/athena",
  "steps": [
    {
      "text": "Make 10,000 sales as a CSV file with a header line, and put it in a new bucket under `raw/sales/`:",
      "code": "seq 1 10000 | awk 'BEGIN{print \"id,region,amount\"} {split(\"us eu ap\",r,\" \"); print $1\",\"r[$1%3+1]\",\"($1%250)+1}' > sales.csv\naws s3 mb s3://course-lake\naws s3 cp sales.csv s3://course-lake/raw/sales/sales.csv"
    },
    "Open **Athena**, then **Workgroups**, and choose **Create workgroup**. Name it `course-lake` and set **Query result location** to `s3://course-lake/results/`. Every query writes its result there as a CSV file; without a location, Athena refuses to run the query.",
    "Open **Query editor** and pick the workgroup `course-lake`. Run `CREATE DATABASE course_lake`. The result says it was free: Athena doesn't charge for DDL statements.",
    {
      "text": "Pick the database `course_lake` and run this statement (copy it into the editor). It stores no data: the table is a description in the Glue Data Catalog of the files under the location.",
      "code": "CREATE EXTERNAL TABLE sales (id int, region string, amount int) ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' LOCATION 's3://course-lake/raw/sales/' TBLPROPERTIES ('skip.header.line.count'='1')"
    },
    "Run `SELECT region, sum(amount) AS total FROM sales GROUP BY region`. Three rows come back, and the result says it scanned about 112 KB: the whole file, although the query uses only two of the three columns. A CSV file is read whole. On AWS this costs the 10 MB minimum, $0.000048; at 1 TB of CSV it would cost $5 every time.",
    "Run `SELECT sum(price) FROM sales`. The query fails, and the result says why: no table it reads has a column `price`, and it lists the columns `sales` has. A failed query isn't charged.",
    {
      "text": "Convert the table to Parquet, partitioned by region, with one statement (CREATE TABLE AS SELECT). Athena writes the new files under `curated/sales_pq/`, one folder per region:",
      "code": "CREATE TABLE sales_pq WITH (format = 'PARQUET', external_location = 's3://course-lake/curated/sales_pq/', partitioned_by = ARRAY['region']) AS SELECT id, amount, region FROM sales"
    },
    "Run `SELECT region, sum(amount) AS total FROM sales_pq GROUP BY region`. The same three rows, but about 2 KB scanned: Parquet is columnar, so the query read only the `amount` column. The checks also say the table is partitioned but the query doesn't filter on the partition key.",
    "Run `SELECT sum(amount) FROM sales_pq WHERE region = 'eu'`. It scanned less than 1 KB: the filter on the partition key made Athena read only the `region=eu` folder. Columnar, partitioned and compressed data is how Athena gets cheaper and faster.",
    "Under **Tables**, open `sales_pq` and choose **Details**. The **Glue Data Catalog** page shows its three partitions, the Parquet files under each folder, and the checks that say whether the table can be queried.",
    {
      "text": "Delete the workgroup with **Delete** on the **Workgroups** page (its query history goes with it). Then delete the database, its tables and the bucket:",
      "code": "aws glue delete-database --name course_lake\naws s3 rb s3://course-lake --force"
    }
  ],
  "note": "The emulator runs Athena with its own engine, not Trino: these statements give the same rows as on AWS, but a few others (`ALTER TABLE … ADD PARTITION`) fail, and it keeps at most 10,000 result rows per query. Crawlers find no tables in the emulator, so this Try it defines the table with DDL; on AWS, a crawler would infer the same table from the files. The bytes scanned differ a little from AWS, because each engine reads Parquet in its own way."
}
```
