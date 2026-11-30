# Amazon DynamoDB in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3. Lines marked **measured** come from our own probes. Fidelity numbers come from that release's `scores.json.gz`.

## 1. What DynamoDB is, in one minute

DynamoDB is a key-value and document database.

- A **table** holds **items**. An item is a set of named **attributes**, like a JSON object, up to **400 KB**.
- Each table has a **primary key**:
  - a **partition key** (`HASH`) alone, or
  - a partition key plus a **sort key** (`RANGE`).

  Only key attributes are declared up front. Every other attribute is free-form.
- **Secondary indexes** let you query by other attributes:
  - a **GSI** (global): its own partition key, can be added at any time;
  - an **LSI** (local): same partition key, different sort key, defined at creation.
- Reads come in two shapes:
  - **Query** reads one partition, optionally narrowed by a sort-key condition. It's fast and the normal choice.
  - **Scan** reads the whole table or index. It's slow on AWS but fine locally.

## 2. How the DynamoDB API works

DynamoDB is a **JSON-over-HTTPS RPC API**. Every call is a `POST /` with the header `X-Amz-Target: DynamoDB_20120810.<Operation>`, signed with SigV4.

### Attribute values ("DynamoDB JSON")
On the wire, every value carries its type:

```json
{ "pk": { "S": "cust#1" }, "total": { "N": "42.5" }, "tags": { "SS": ["a", "b"] },
  "meta": { "M": { "ok": { "BOOL": true }, "list": { "L": [ { "N": "1" }, { "NULL": true } ] } } } }
```

| Type | Meaning |
|---|---|
| `S`, `N`, `B` | String, number (sent as a string), binary |
| `BOOL`, `NULL` | Boolean, null |
| `M`, `L` | Map (object), list (array) |
| `SS`, `NS`, `BS` | Sets of strings, numbers, binaries |

SDK helpers such as `marshall` / `unmarshall` (JS `@aws-sdk/util-dynamodb`) and boto3's `Table` resource convert between plain JSON and this format.

### Expressions
Conditions and updates are small expression strings with placeholders:

```text
KeyConditionExpression:  pk = :p AND begins_with(sk, :prefix)
FilterExpression:        #total > :min            (applied after reading)
UpdateExpression:        SET #s = :s ADD visits :one
ConditionExpression:     attribute_not_exists(pk) (makes a put "create only")
ExpressionAttributeNames:  { "#total": "total", "#s": "status" }
ExpressionAttributeValues: { ":p": {"S": "cust#1"}, ":min": {"N": "400"} }
```

Many common words are **reserved keywords** (`status`, `total`, `name`, `date`, `count`, …). Always alias attribute names with `#name`. **Measured:** the emulator enforces this, so `total > :t` fails with *"Attribute name is a reserved keyword"*.

### Paging
`Scan` and `Query` return at most `Limit` items (and at most 1 MB on AWS). If `LastEvaluatedKey` comes back, pass it as `ExclusiveStartKey` for the next page.

### Main operations

| Group | Operations |
|---|---|
| Tables | `CreateTable`, `DescribeTable`, `ListTables`, `UpdateTable`, `DeleteTable` |
| Items | `PutItem`, `GetItem`, `UpdateItem`, `DeleteItem` |
| Reads | `Query`, `Scan` |
| Batches | `BatchWriteItem` (up to 25), `BatchGetItem` (up to 100) |
| Transactions | `TransactWriteItems`, `TransactGetItems` |
| SQL-like | `ExecuteStatement` (PartiQL: `SELECT * FROM "t" WHERE pk = 'x'`) |
| Extras | `UpdateTimeToLive`, streams (`StreamSpecification`), tags, backups |

## 3. What AWS Emulator gives you for DynamoDB

### Coverage
- **Fidelity:** 2,564 of 2,778 DynamoDB checks pass (**92%**). For DynamoDB-only checks, 1,936 of 2,100 pass (92%).
- Most failing checks are about **validation details**: which error is reported first, and the exact wording of an error. Normal reads and writes behave like AWS.

### Measured behaviour

| Area | Result |
|---|---|
| CreateTable with GSI + LSI, on-demand billing | Works |
| Table status | `CREATING` is returned by CreateTable; a `DescribeTable` during creation **waits about 3 s** and returns `ACTIVE` |
| Put / Get / Update (with `ReturnValues`) / Delete | Work |
| Conditional writes | Work: `ConditionalCheckFailedException` as on AWS |
| Query (key condition, `begins_with`, descending), GSI and LSI queries | Work |
| Scan with `Limit` + `ExclusiveStartKey` paging, filters | Work |
| Transactions, BatchWriteItem (25) | Work |
| Maps, lists, sets, numbers with decimals | Stored and returned correctly |
| **Item size** | **400 KB limit enforced**: 401 KB fails with *"Item size has exceeded the maximum allowed size"*, 390 KB works |
| **Items per table** | **No limit seen**: 1,578 items fine (unlike S3's 1,000 objects per bucket) |
| **`ItemCount` / `TableSizeBytes`** | **Always 0.** AWS refreshes them about every 6 hours; the emulator never does. Count with `Scan` + `Select: "COUNT"` |
| TTL | `UpdateTimeToLive` → `ENABLING`, then `ENABLED` a few seconds later. **Expired items are really deleted, within about 12 s** (AWS: typically within a few days). A second change right after the first is refused |
| Streams | Can be enabled and the table gets a `LatestStreamArn`. To change the view type, turn the stream off first. Lambda triggers from streams are a known gap |
| UpdateTable | Puts the table in `UPDATING` for a few seconds. **`DeleteTable` fails with `ResourceInUseException` until it is `ACTIVE` again**. Reads and writes work meanwhile |
| Adding a GSI | One change at a time (`ResourceInUseException` meanwhile). The table is `UPDATING`, and the index stays `CREATING` a little longer than the table: about 6 s in all. **The emulator already answers a Scan of a `CREATING` index; AWS refuses it**, so wait for `ACTIVE`. Names have at least 3 characters |
| PartiQL | `SELECT`, `INSERT`, `UPDATE`, `DELETE` and paging (`NextToken`) work. `UPDATE` and `DELETE` need the full primary key. `INSERT` of an existing key → `DuplicateItemException` |
| Deletion protection | Enforced by `DeleteTable` |
| Tags | `TagResource` works; `ListTagsOfResource` shows the tags a moment later |
| Point-in-time recovery | `DescribeContinuousBackups` reports `ENABLED` |
| DeleteTable | Returns `DELETING`; the table is gone within a few seconds |
| Speed | 1–5 ms per call (**measured**) |

### Known gaps (from the emulator's `issues/` folder and fidelity report)
- Error **wording and precedence** on invalid requests differ from AWS (many `ValidationException` checks).
- **Global tables** (`CreateGlobalTable`, replicas) are stubs.
- **CloudWatch metrics** for DynamoDB are not published.
- **Streams → Lambda** triggers and some stream description fields are incomplete.
- Some **PartiQL** edge cases (unusual number literals, `INSERT` of a bag of items) are wrong.
- Everything is **in memory**: tables disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws dynamodb create-table --table-name orders \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST
aws dynamodb put-item --table-name orders --item '{"pk":{"S":"cust#1"},"sk":{"S":"order#001"},"total":{"N":"42.5"}}'
aws dynamodb query --table-name orders --key-condition-expression "pk = :p" \
  --expression-attribute-values '{":p":{"S":"cust#1"}}'
```

### JavaScript / TypeScript
```ts
import { DynamoDBClient, QueryCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";

// Same endpoint, credentials and CA handling as S3 (see s3.md §4.3), without forcePathStyle.
const db = new DynamoDBClient({ region: "us-east-1", endpoint: "https://127.0.0.1:9297", credentials, requestHandler });

const out = await db.send(new QueryCommand({
  TableName: "orders",
  KeyConditionExpression: "pk = :p AND begins_with(sk, :s)",
  ExpressionAttributeValues: marshall({ ":p": "cust#1", ":s": "order#" }),
}));
console.log(out.Items?.map((item) => unmarshall(item)));
```

### Python (boto3)
```python
import boto3
table = boto3.resource("dynamodb").Table("orders")
table.put_item(Item={"pk": "cust#1", "sk": "order#002", "total": 10})
print(table.query(KeyConditionExpression="pk = :p", ExpressionAttributeValues={":p": "cust#1"})["Items"])
```

## 5. Practical rules

1. After `CreateTable`, wait for `ACTIVE` (`aws dynamodb wait table-exists`, or the SDK waiter). In the emulator it takes about 3 s.
2. Don't trust `ItemCount` / `TableSizeBytes`: count with `Scan` + `Select: "COUNT"`.
3. Alias every attribute name in expressions (`#name`). Reserved keywords are enforced.
4. Keep items under 400 KB, and write in batches of at most 25.
5. Don't delete a table right after `UpdateTable`: wait until it's `ACTIVE`.
6. Don't turn on TTL on data you want to keep: items that already expired disappear within seconds.
7. Test global tables, stream-triggered Lambdas and CloudWatch alarms on real AWS.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator) (fidelity scores, `issues/`)
- [Amazon DynamoDB developer guide](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/)
- Our probe scripts (JS SDK v3, AWS CLI v2, emulator 1.0.635), 2026-11-27 and 2026-11-30
