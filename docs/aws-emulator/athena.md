# Amazon Athena in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Athena, in one minute
Athena runs **SQL over files in S3**, with no server or cluster.

- A **table** is a schema in the **Glue Data Catalog** ([glue.md](glue.md)) that points at a folder in S3: CSV, JSON, Parquet, ORC, compressed or not. `CREATE EXTERNAL TABLE` writes only the schema; the files stay where they are.
- A query runs in a **workgroup**, which sets where results go (an S3 **output location**), whether queries may override it, and how many bytes a query may scan.
- You pay **by data scanned**: $5 per TB in most Regions, with a **10 MB minimum** per query; DDL and failed queries are free. **Columnar formats** (Parquet, ORC) read only the columns a query uses, **compression** shrinks what's read, and **partitions** (`dt=2026-12-01/` folders) let a filter skip whole folders.
- `CREATE TABLE AS SELECT` (CTAS) and `UNLOAD` write query results as new files, for example CSV converted to partitioned Parquet.
- Partitions must be in the catalog before a query sees them: `MSCK REPAIR TABLE`, `ALTER TABLE ADD PARTITION`, a Glue crawler, or partition projection.

## 2. How the API works
JSON over HTTP (`X-Amz-Target: AmazonAthena.<Operation>`), service name `athena`.

| Group | Operations |
|---|---|
| Queries | `StartQueryExecution` (SQL, database, workgroup, output location), `GetQueryExecution` (state, reason, bytes scanned, statement type), `GetQueryResults` (1,000 rows a page, the header first), `StopQueryExecution`, `ListQueryExecutions`, `BatchGetQueryExecution` |
| Workgroups | `CreateWorkGroup`, `GetWorkGroup`, `UpdateWorkGroup`, `DeleteWorkGroup`, `ListWorkGroups` |
| Saved queries | `CreateNamedQuery`, `ListNamedQueries`, `BatchGetNamedQuery`, `DeleteNamedQuery` |
| Catalogs | `ListDataCatalogs` (`AwsDataCatalog`, type `GLUE`), `ListDatabases`, `ListTableMetadata` |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

**The JavaScript SDK changed protocol.** `@aws-sdk/client-athena` 3.1185 sends REST-JSON (`POST /batch-get-query-executions`, …), which the emulator answers with "missing required header `x-amz-target`". Give the client JSON 1.1 again: `new AthenaClient({ ...config, protocol: AwsJson1_1Protocol })`, with `AwsJson1_1Protocol` from `@aws-sdk/core/protocols`. The AWS CLI still sends JSON 1.1.

A query is asynchronous: start it, poll `GetQueryExecution` until `SUCCEEDED`, `FAILED` or `CANCELLED`, then read the results (or the `<id>.csv` file in the output location).

## 3. What AWS Emulator gives you
- **The right rows** for ordinary SQL over CSV, gzipped CSV, JSON and Parquet.
- **A real cost model**: bytes scanned follow the format, the compression, the columns read and the partitions.
- **CTAS and UNLOAD write real Parquet files**, partitioned when asked.

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_athena_workgroup` (enforced output location, scan limit) and `aws_athena_named_query`, with a Glue database and table, apply in seconds and re-plan with **no changes** |
| Workgroups | `primary` exists, engine version 3, **no output location**. A query with none: `InvalidRequestException` "No output location provided. You did not provide an output location for your query results. Either specify an S3 bucket location or enable Athena managed query results in your workgroup settings." With `EnforceWorkGroupConfiguration`, the workgroup's location wins over the query's. `BytesScannedCutoffPerQuery` below 10 MB: "valid min value: 10000000". A second workgroup with the same name: "WorkGroup is already created"; a missing one: "WorkGroup is not found." |
| **SQL** | CSV with `skip.header.line.count`, gzipped CSV and JSON (`org.openx.data.jsonserde.JsonSerDe`) tables give the right rows. `WHERE`, `ORDER BY`, `GROUP BY` with `count`, `sum`, `avg`, `round`; joins; `CREATE VIEW`; `INSERT INTO`; `SHOW TABLES`, `SHOW DATABASES`; `CREATE DATABASE`. A 2.4 MB CSV of 200,000 rows grouped correctly |
| **Bytes scanned** | The bytes read. On 10,000 rows: CSV 108,101 (the whole file, whatever the columns); gzipped CSV 38,200; Parquet, every column 50,542; Parquet, one column 9,014; Parquet partitioned by region with a region filter 3,232. On a CSV partitioned by day, one day's filter scanned 51 of 153 bytes. DDL scans 0 |
| **CTAS and UNLOAD** | `CREATE TABLE … WITH (format='PARQUET', external_location=…, partitioned_by=ARRAY['region']) AS SELECT` writes `.parquet` files under `region=<value>/` and registers the table and its partitions. `UNLOAD (SELECT …) TO 's3://…' WITH (format='PARQUET')` writes a Parquet file |
| **Partitions** | `MSCK REPAIR TABLE` adds `dt=…` folders as partitions (Glue `GetPartitions`). **A partitioned table returns every folder's rows before MSCK** (AWS returns none until the partitions are in the catalog). **`ALTER TABLE … ADD PARTITION` fails** with a SQLite error: "near "(": syntax error in ALTER TABLE … at offset 38" |
| **Errors** | A missing table is a failed query: `TABLE_NOT_FOUND: line 1:15: Table 'awsdatacatalog.lake.nope' does not exist` (`AthenaError` category 2, type 1301). A missing column: `COLUMN_NOT_FOUND: line 1:8: Column 'nope' cannot be resolved`. **A syntax error is refused by `StartQueryExecution`** (`InvalidRequestException` "line 1:1: mismatched input 'SELEC'. Expecting: …"), with no query execution. A table that exists: "AlreadyExistsException(message:Table big already exist)". A missing query ID: "QueryExecution … was not found" |
| **Result size** | **A query keeps at most 10,000 result rows**: more fails with "the result set exceeded the 10000 rows this emulator retains for one query" (a CTAS too). `GetQueryResults` pages by 1,000 rows, the header row first; 2,500 rows came in three pages |
| Results in S3 | A `SELECT` writes `<id>.csv` and `<id>.csv.metadata`; DDL and `SHOW` write `<id>.txt`. **A bucket holds at most 1,000 objects here**, so an output bucket fills after about 500 queries |
| Other | `StatementType` `DML`, `DDL` or `UTILITY` with `SubstatementType` (`SELECT`, `CREATE_TABLE`, `UNLOAD`, `SHOW_DATABASES`). `StopQueryExecution`: `CANCELLED` "Query cancelled by user". `EXPLAIN` prints SQLite opcodes. Named queries are kept per workgroup. `EngineExecutionTimeInMillis` is a few milliseconds |
| Tags | Workgroups take tags, but **the tagging API doesn't return workgroups** |

### Differences from AWS
1. **The engine is SQLite underneath**: ordinary SQL gives Athena's answers, but some statements fail with SQLite's messages (`ALTER TABLE ADD PARTITION`), and `EXPLAIN` shows SQLite's plan.
2. **Partitioned tables return rows before their partitions are loaded.** "New data doesn't show until MSCK REPAIR TABLE" can't be reproduced.
3. Syntax errors are refused at start, instead of a failed query.
4. At most 10,000 result rows per query; about 500 queries per output bucket (1,000 objects).

### Known gaps
- Not measured: Spark notebooks, federated queries (Lambda connectors), partition projection, prepared statements, Iceberg tables, capacity reservations, workgroup scan limits actually stopping a query (the minimum is 10 MB).
- Everything is in memory: tables and results disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws s3 mb s3://lake
aws s3 cp sales.csv s3://lake/raw/sales/sales.csv
run() {
  id=$(aws athena start-query-execution --query-string "$1" \
    --result-configuration OutputLocation=s3://lake/results/ --query QueryExecutionId --output text)
  until aws athena get-query-execution --query-execution-id "$id" --query 'QueryExecution.Status.State' --output text \
    | grep -qE 'SUCCEEDED|FAILED|CANCELLED'; do sleep 1; done
  aws athena get-query-execution --query-execution-id "$id" \
    --query 'QueryExecution.[Status.State,Status.StateChangeReason,Statistics.DataScannedInBytes]' --output text
}
run "CREATE DATABASE lake"
run "CREATE EXTERNAL TABLE lake.sales (id int, name string, region string, amount int)
     ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' LOCATION 's3://lake/raw/sales/'
     TBLPROPERTIES ('skip.header.line.count'='1')"
run "SELECT region, sum(amount) FROM lake.sales GROUP BY region"
aws athena get-query-results --query-execution-id "$id" --query 'ResultSet.Rows[].Data[].VarCharValue'
run "CREATE TABLE lake.sales_pq WITH (format='PARQUET', external_location='s3://lake/curated/sales/',
     partitioned_by=ARRAY['region']) AS SELECT id, name, amount, region FROM lake.sales"
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_athena_workgroup" "lake" {
  name          = "tf26"
  force_destroy = true
  configuration {
    enforce_workgroup_configuration = true
    bytes_scanned_cutoff_per_query  = 10485760
    result_configuration { output_location = "s3://${aws_s3_bucket.lake.id}/results/" }
  }
}
resource "aws_athena_named_query" "top" {
  name      = "tf26-top"
  workgroup = aws_athena_workgroup.lake.name
  database  = aws_glue_catalog_database.lake.name
  query     = "SELECT region, sum(amount) AS total FROM sales GROUP BY region ORDER BY total DESC"
}
```
Add `athena` and `glue` (and `s3`) to the provider's `endpoints`.

## 5. In the console
- **Athena** (epic 26): `/athena` is the **query editor**. On the side, the database and workgroup (with where its results go) and the tables of the database: open one for its columns and partition keys, **Preview** to fill in a `SELECT … LIMIT 10`, **Details** for its Glue page. The SQL box runs with **Run** or ⌘/Ctrl + Enter; **Save** keeps it as a saved query. When the workgroup has no output location, a **Query result location** field appears, and the query is refused without one.
  - Each run shows its **result**: the state, run time and bytes scanned; a verdict ("Succeeded in 0.5 s: 3 rows, 111.9 KB scanned. On AWS: $0.000048 (the 10 MB minimum)."); checks for what was scanned, **the cost on AWS** ($5 per TB, rounded up to the megabyte, 10 MB minimum; DDL and `SHOW` free), and for each table read, its format (CSV read whole; Parquet reads only its columns), compression, and whether the query filtered on its partition key; then the rows, 500 a page.
  - **Why a query failed**, in words: a missing table names the database that has it ("Database default has no table sales: it's in course_lake"), or lists the tables and databases there are; a missing column lists each table's columns; more than 10,000 rows, a statement the engine can't run (`ALTER TABLE … ADD PARTITION`, with Load partitions as the way out) and a table that already exists each get their own explanation. A syntax error is refused above the editor, as the emulator refuses it at start.
  - **A query's page** (`/athena/query?id=`): the same result, the SQL, details (statement type, times, cost, the result file with a link to its bucket, the error type) and **Open in editor**. A running query has **Cancel**.
  - **Recent queries** (`/athena/history`): the newest 50 of a workgroup with state, run time, bytes scanned and SQL. **Saved queries**: open one in the editor, save or delete. **Workgroups**: output location, override, scan limit, and how many result files sit under the output location (and objects in its bucket, of 1,000), with **Clean up results** (deletes only the `<query id>.csv`, `.csv.metadata` and `.txt` files there), Edit, Create and Delete (not `primary`).
  - Home counts workgroups.
  - **Course:** unit 14's data lakes lesson has a Try it: a 10,000-row CSV scans about 112 KB; a missing column is explained; CTAS to partitioned Parquet scans about 2 KB, and a partition filter less than 1 KB.

## 6. Practical rules
1. Use the emulator to check your table definitions, your SQL and how much a layout scans: CSV against Parquet, partitioned or not, compressed or not.
2. Give each project its own output bucket, or delete old results: each query writes one or two objects, and a bucket holds 1,000.
3. Keep test data under 10,000 result rows per query.
4. Load partitions with `MSCK REPAIR TABLE`; test `ALTER TABLE ADD PARTITION`, partition projection and "partitions not loaded yet" on AWS.
5. Test anything beyond ordinary SQL (window functions, `UNNEST`, Trino-only functions) on AWS before relying on it.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Athena user guide](https://docs.aws.amazon.com/athena/latest/ug/what-is.html), [partitioning data](https://docs.aws.amazon.com/athena/latest/ug/partitions.html), [CTAS](https://docs.aws.amazon.com/athena/latest/ug/ctas.html), [Athena pricing](https://aws.amazon.com/athena/pricing/)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
