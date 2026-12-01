# DocumentDB in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-01) in Docker on macOS, in a separate emulator, with the AWS CLI v2, the official MongoDB driver for Node.js (6.22) and Terraform (provider 5.x). The same 128 checks ran on a real **MongoDB 5.0** replica set, to know what is right. **1.0.961**, the newest LTS that day: see §6. Everything here is **measured** by our own probes, unless it says otherwise.

## 1. In short
**Yes for infrastructure, no for data.** The emulator has no MongoDB or DocumentDB inside. It answers the MongoDB protocol with an imitation that knows the basics, and **corrupts data in some updates without an error**.

| You want to | Use the emulator? |
|---|---|
| Check that your Terraform creates a cluster | **Yes** |
| Insert, find by simple conditions, update with `$set` and `$inc`, delete | Yes, for simple tests |
| Use arrays, aggregations, transactions or change streams | **No** |
| Develop an app | **No.** Run a real MongoDB container (§7) |

- **Of 128 checks, 62 are right, 36 are refused, and 30 give a wrong answer without an error.** The reference is MongoDB, which isn't exactly DocumentDB: a few of the 128 may differ on AWS too.
- **Fidelity (1.0.635, published):** 15 of 41 checks that involve DocumentDB pass; elastic clusters 46 of 47. Elastic clusters answer data with the same engine as the others: exactly the same 62 of 128.

## 2. Clusters
| | |
|---|---|
| Create | Available within a few seconds. Versions 3.6 to 8.0 are offered |
| Cluster and reader endpoints | `…docdb.amazonaws.com:27017`, **Amazon addresses that nothing answers here.** Don't point an app with real passwords at them |
| Instance endpoint | `127.0.0.1:<random port>`, inside the container. It answers |
| Connection | TLS (`ca.pem`) and the password are required: without them it is refused. Use `directConnection=true&retryWrites=false` |
| Managed password | A real secret in Secrets Manager |
| Elastic clusters | Active within a few seconds, with a local endpoint |
| Network | No network interface, so its VPC could be deleted. **The console refuses** ([rds.md](rds.md)) |
| In the RDS API | Yes: the console's RDS pages list DocumentDB clusters, read only |

## 3. Data: what works
`insertOne`/`insertMany`, `find` with `$eq` `$ne` `$gt` `$gte` `$lt` `$in` `$nin` `$and` `$or` `$nor` `$not` `$exists` `$type` `$all` `$size`, dotted fields, sort, skip, limit, projection of fields, counts, `distinct`, `$set` `$unset` `$inc` `$mul` `$rename`, simple `$push`, upsert, replace, bulk writes, unique and compound indexes, large cursors, the 16 MB limit. In aggregations: `$match`, `$sort`, `$limit`, `$count`, `$project` of fields, and `$group` with plain fields.

## 4. Data: wrong, without an error
| Request | Real | Emulator |
|---|---|---|
| `$push` or `$addToSet` with `$each` | Adds the values | **Stores the operator itself** (`{"$each": […]}`) in the array |
| `$[]` and `$[name]` (array filters) | Change elements | **Replaces the array with an object**: the data is lost |
| `items.$.q` (positional) | Changes the element | Changes nothing |
| `$pull` with a condition | Removes elements | Removes nothing |
| `$set: { _id }`, or two operators on one field | Refused | Accepted |
| Conditions inside arrays (`"items.s": "r"`) | Finds | Finds nothing |
| A regular expression (`/^z/i`) | Finds | Finds nothing |
| `$project` with any expression (`$cond`, `$concat`, dates, math, arrays…) | The value | **The field is missing**, or the original field comes back |
| `$group` by an expression (per month) | Groups | Wrong groups: the expression itself is the key |
| `$sum` of `Decimal128` | 0.3 | 0 |
| A TTL index, a capped collection | Kept, enforced | Accepted and forgotten |
| `$slice` and `$elemMatch` in a projection | Applied | Ignored |

## 5. Data: refused
- **Transactions**, all of them, and **change streams**.
- **`findOneAndUpdate`, `findOneAndDelete`, `findOneAndReplace`** (`findAndModify`).
- Aggregation stages: `$lookup`, `$unwind`, `$addFields`, `$replaceRoot`, `$sample`, `$redact`, `$out`.
- Queries: `$elemMatch`, `$regex`, `$expr`, `$mod`, `$jsonSchema`, `$text`, `$near`, bit operators.
- Updates: `$min`, `$max`, `$pop`, `$pullAll`, `$currentDate`, `$bit`.
- Commands: `explain`, `createUser`, `renameCollection`, `dbStats`, `collStats`.
- A sparse unique index refuses two documents without the field.

### Terraform
A subnet group, a cluster and an instance apply (30 s and 40 s: the provider waits), show no drift, and destroy.

## 6. 1.0.961
The same 62, 36 and 30 checks. The cluster endpoints are now `….docdb.localhost`, no longer Amazon addresses.

## 7. For an app: a real container
```bash
docker run -d --name mongo --memory=700m -p 127.0.0.1:27018:27017 mongo:5.0 --replSet rs0 --bind_ip_all --wiredTigerCacheSizeGB 0.25
docker exec mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
```
**188 MiB of memory** after our checks, 1.07 GB on disk. Connect with `mongodb://127.0.0.1:27018/?directConnection=true`. A replica set is needed for transactions and change streams. It has no password: publish it on `127.0.0.1` only. MongoDB accepts more than DocumentDB does, so test what is special to DocumentDB on AWS.

## Sources
- Our probes, 2026-12-01
- [What is AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html) and [its fidelity](https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html): nothing specific to DocumentDB
- [AWS Emulator releases](https://github.com/aws/aws-emulator/releases) (fidelity scores)
