# AWS Glue in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Glue, in one minute
Glue is a serverless data integration service with three parts:

- The **Data Catalog**: databases and tables (columns, format, SerDe, S3 location, partitions) that Athena, EMR, Redshift Spectrum and Lake Formation read. Athena's `CREATE EXTERNAL TABLE` writes here.
- **Crawlers** scan a data store, infer the schema and the partitions, and create or update catalog tables. They need a role that trusts `glue.amazonaws.com`.
- **ETL jobs** run Spark or Python shell scripts from S3, without servers, billed per second; job bookmarks remember what was processed.

## 2. How the API works
JSON over HTTP (`X-Amz-Target: AWSGlue.<Operation>`), service name `glue`.

| Group | Operations |
|---|---|
| Catalog | `CreateDatabase`, `GetDatabase(s)`, `DeleteDatabase`, `CreateTable`, `GetTable(s)`, `UpdateTable`, `DeleteTable`, `GetTableVersions`, `GetPartitions`, `BatchCreatePartition` |
| Crawlers | `CreateCrawler`, `StartCrawler`, `GetCrawler(s)`, `GetCrawlerMetrics` |
| Jobs | `CreateJob`, `StartJobRun`, `GetJobRun(s)` |
| Tags | `TagResource`, `UntagResource`, `GetTags` |

## 3. What AWS Emulator gives you
- **The Data Catalog works and is shared with Athena** ([athena.md](athena.md)).
- **Crawlers and jobs accept their settings but do nothing.**

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_glue_catalog_database` and `aws_glue_catalog_table` (CSV, LazySimpleSerDe, four columns) apply in a second and re-plan with **no changes** |
| **Catalog** | Tables made with Athena DDL are Glue tables (`EXTERNAL_TABLE`, location, `LazySimpleSerDe` or `JsonSerDe`, partition keys); a table made with `CreateTable` is queryable in Athena at once. `GetPartitions` lists what `MSCK REPAIR TABLE` and CTAS added. `GetTableVersions` works |
| Errors | A missing database: `EntityNotFoundException` "Database nope not found."; a missing table: "Entity Not Found"; a database that exists: `AlreadyExistsException` "Database already exists."; `DeleteDatabase` removes its tables too |
| **Crawlers** | `StartCrawler` ends `READY` with `LastCrawl.Status` `SUCCEEDED` after about 3 seconds, but **creates no table** (`GetCrawlerMetrics`: `TablesCreated` 0), on a folder with a CSV header or on several folders. A role that doesn't trust Glue is refused at creation: `InvalidInputException` "Service is unable to assume provided role. Please verify role's TrustPolicy" |
| **Jobs** | A Python shell or Spark (`glueetl`) job **fails at once**: "Script file doesn't exist: s3://…/job.py", although the script is in the bucket. Its log group is `/aws-glue/python-jobs` |
| Tags | **The tagging API returns Glue databases and crawlers**, not tables |
| Lake Formation | `GetDataLakeSettings` answers (no admins); `ListPermissions` lists three default grants. Not measured further |

### Differences from AWS
1. **Crawlers create no tables**: write the `CREATE EXTERNAL TABLE` (or a Glue table) yourself.
2. **Jobs don't run.**

### Known gaps
- Not measured: workflows, triggers, connections, Data Quality, streaming ETL, schema registry, Lake Formation permissions being enforced by Athena.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws glue create-database --database-input Name=lake
aws glue get-tables --database-name lake --query 'TableList[].[Name,StorageDescriptor.Location]' --output table
aws glue get-partitions --database-name lake --table-name clicks --query 'Partitions[].Values'
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_glue_catalog_database" "lake" { name = "tf26_lake" }
resource "aws_glue_catalog_table" "sales" {
  name          = "sales"
  database_name = aws_glue_catalog_database.lake.name
  table_type    = "EXTERNAL_TABLE"
  parameters    = { classification = "csv", "skip.header.line.count" = "1" }
  storage_descriptor {
    location      = "s3://${aws_s3_bucket.lake.id}/raw/sales/"
    input_format  = "org.apache.hadoop.mapred.TextInputFormat"
    output_format = "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat"
    ser_de_info {
      serialization_library = "org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe"
      parameters            = { "field.delim" = "," }
    }
    columns {
      name = "id"
      type = "int"
    }
    # name, region, amount …
  }
}
```
Add `glue` to the provider's `endpoints`.

## 5. In the console
- **Glue Data Catalog** (epic 26): `/glue` lists the **databases** (tables, description, location), with **Create database** and Delete (its tables go with it; the files stay), and under them each database's **tables**: format, number of columns, partition keys, location (linked to its bucket) and **Query**, which opens the Athena editor with a `SELECT … LIMIT 10`.
  - **A table's page** (`/glue/table?database=&name=`): **Can it be queried?**, a verdict ("Ready to query: Parquet, 3 files, 40.9 KB, 3 partitions.") with checks read from the definition and from the files under its location: files there or none, the format (CSV read whole; Parquet and ORC columnar), compression, a header line the table doesn't skip (the first 1 KB of a file compared with the column names), partition folders not loaded, and how full the bucket is (1,000 objects). Views say they store a query, not data.
  - **Load partitions** runs `MSCK REPAIR TABLE` in Athena (in `primary`; its results go to `s3://<the table's bucket>/athena-results/` when the workgroup has no location) and links to the query.
  - Columns (with the partition keys), partitions (values, location) and the folders not yet loaded, the newest 100 files with their sizes, details (SerDe, input format, compression), table properties and the **DDL** that would make the table again. **Query table** and **Delete** (only the definition; the files stay).
  - Home counts catalog tables; *Resources by tag* links a Glue database to its place on `/glue`.

## 6. Practical rules
1. Use the emulator's catalog for tables and partitions, through Athena DDL, the Glue API or Terraform.
2. Don't rely on crawlers or jobs here: test them on AWS, or run Spark locally.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Glue developer guide](https://docs.aws.amazon.com/glue/latest/dg/what-is-glue.html), [Data Catalog](https://docs.aws.amazon.com/glue/latest/dg/catalog-and-crawler.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
