# Amazon Kinesis Data Streams in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What Kinesis Data Streams is, in one minute
A Kinesis **data stream** is an ordered log of records that several consumers read, each at its own pace.

- A stream is split into **shards**. A record's **partition key** picks its shard; records of one key stay in order.
- Consumers read a shard from a position: `TRIM_HORIZON` (the oldest record), `LATEST`, or a sequence number. Records stay for the **retention period** (24 hours by default, up to 365 days), whether read or not.
- **On-demand** streams manage their shards themselves and are paid per stream-hour and per GB written. **Provisioned** streams have the shard count you set, paid per shard-hour; each shard takes 1 MB/s or 1,000 records a second in.
- A Lambda **event source mapping** reads a stream and calls a function with batches of records.
- A stream can be **encrypted** with a KMS key (`EncryptionType = KMS`, [kms.md](kms.md)).

```text
producers ─ PutRecord(partition key) ─→ stream ─ shard 0 ─┐
                                               └ shard 1 ─┴─→ event source mapping ─→ function
                                                          └─→ another consumer (GetRecords)
```

## 2. How the API works
AWS JSON protocol (`X-Amz-Target: Kinesis_20131202.<Operation>`), under the service name `kinesis`. Streams are addressed by name (or ARN): `arn:aws:kinesis:us-east-1:000000000000:stream/<name>`.

| Group | Operations |
|---|---|
| Streams | `CreateStream`, `DescribeStreamSummary`, `ListStreams` (`StreamSummaries` with each stream's mode and status), `ListShards`, `UpdateShardCount`, `DeleteStream` |
| Retention, encryption | `IncreaseStreamRetentionPeriod`, `DecreaseStreamRetentionPeriod`, `StartStreamEncryption`, `StopStreamEncryption` |
| Writing | `PutRecord`, `PutRecords` |
| Reading | `GetShardIterator`, `GetRecords` |
| Tags | `AddTagsToStream`, `ListTagsForStream` (50 at a time, then `ExclusiveStartTagKey`), `RemoveTagsFromStream`; `ListTagsForResource` by ARN |
| Lambda | `CreateEventSourceMapping` (Lambda API) |

## 3. What AWS Emulator gives you

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_kinesis_stream` applies (20 s for an on-demand stream), re-plans with **no changes**, and destroys in 10 s. Provider 5.x calls it `aws_kinesis_stream` (there is no `aws_kinesis_data_stream`) |
| On-demand stream | `ACTIVE`, `ON_DEMAND`, **4 open shards**, 24 hours of retention |
| Provisioned stream | `shard_count = 2`, `retention_period = 168`, encrypted with a KMS key: `PROVISIONED`, 2 open shards, 168 hours. A design stack also applied 200 and 48 hours, read back as set |
| Encryption | `DescribeStreamSummary` returns `EncryptionType: KMS` and `KeyId`: the key's full ARN |
| Resharding | `update-shard-count --target-shard-count 3 --scaling-type UNIFORM_SCALING` on the 2-shard stream: `ACTIVE` with 3 open shards within 3 s |
| Writing | `put-record` returns the shard and a sequence number. On the on-demand stream, key `a` went to `shardId-000000000000` and key `b` to `shardId-000000000002`. On the encrypted 2-shard stream, keys `u1`, `u2`, `u3` went to shards 1, 0, 0 |
| Reading | `get-records` from `TRIM_HORIZON` returned each shard's own records (2 on shard 0 of the encrypted stream) |
| `ListStreams` | `StreamSummaries` give each stream's name, ARN, mode and status |
| Tags | `list-tags-for-stream` and `list-tags-for-resource` (by ARN) return them |
| Tagging API | **Doesn't find streams**, with a tag filter or with `--resource-type-filters kinesis:stream` ([tagging.md](tagging.md)) |
| **Lambda trigger** | The event source mapping (`starting_position = "LATEST"`, `batch_size = 100`) applies and is listed `Enabled`, and the tagging API finds it. **It delivered nothing**: 12 s after three records were put, the function had never run (no log group). SQS mappings don't deliver either ([sqs.md](sqs.md)) |
| Read positions (measured 2026-12-07) | `TRIM_HORIZON`, `LATEST`, `AT_SEQUENCE_NUMBER`, `AFTER_SEQUENCE_NUMBER` and `AT_TIMESTAMP` all work, and `GetRecords` reports `MillisBehindLatest` (0 when caught up). After an empty `LATEST` read, the `NextShardIterator` returns records put later; a new `LATEST` iterator would skip them |
| Closed shards | After resharding, a closed shard keeps its `EndingSequenceNumber` and its records. Its last read returns `NextShardIterator: null` and `ChildShards` |
| Resharding limits | `UpdateShardCount` scales by at most 2x per call. The stream is `UPDATING` for a few seconds after, and a retention change is refused (`ResourceInUseException`) until it is `ACTIVE` |
| Limits | A record (data and key) of at most **1 MiB** (AWS takes 10 MiB since October 2025). Retention of at least 24 hours |
| Disabled key | `GetRecords` on a stream encrypted with a disabled key fails with `KMSDisabledException` |
| Consumers | `RegisterStreamConsumer` works; consumers are listed with their status |
| Designs | A design stack with two streams (one provisioned and encrypted, one on-demand), two functions and an instance that put records, and a function triggered by each stream applied, re-planned clean, and was read back block for block ([§5](#5-in-the-console)) |

### Known gaps
- **Lambda event source mappings on a stream don't deliver**: test stream consumers on AWS.
- Records are limited to 1 MiB, not AWS's 10 MiB.
- Not measured: `PutRecords`, `SubscribeToShard` (enhanced fan-out push), Kinesis Data Firehose, write limits per shard.
- Everything is in memory: streams and their records disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws kinesis list-streams --query 'StreamSummaries[].[StreamName,StreamModeDetails.StreamMode,StreamStatus]' --output text
aws kinesis describe-stream-summary --stream-name clicks \
  --query 'StreamDescriptionSummary.[StreamStatus,StreamModeDetails.StreamMode,OpenShardCount,RetentionPeriodHours,EncryptionType,KeyId]' --output text
aws kinesis put-record --stream-name clicks --partition-key a --data $(printf 'click-1' | base64)
for S in $(aws kinesis list-shards --stream-name clicks --query 'Shards[].ShardId' --output text); do
  IT=$(aws kinesis get-shard-iterator --stream-name clicks --shard-id $S --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text)
  aws kinesis get-records --shard-iterator $IT --query 'Records[].Data' --output text
done
aws kinesis update-shard-count --stream-name clicks --target-shard-count 3 --scaling-type UNIFORM_SCALING
aws kinesis list-tags-for-stream --stream-name clicks
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_kinesis_stream" "clicks" {
  name             = "clicks"
  shard_count      = 2       # provisioned only
  retention_period = 168
  encryption_type  = "KMS"
  kms_key_id       = aws_kms_key.k.arn
  stream_mode_details { stream_mode = "PROVISIONED" }
}

resource "aws_kinesis_stream" "events" {
  name = "events"
  stream_mode_details { stream_mode = "ON_DEMAND" }
}

resource "aws_lambda_event_source_mapping" "clicks" {
  event_source_arn  = aws_kinesis_stream.clicks.arn
  function_name     = aws_lambda_function.fn.arn
  starting_position = "LATEST"
  batch_size        = 100
}
```
The function's role needs `kinesis:DescribeStream`, `DescribeStreamSummary`, `GetRecords`, `GetShardIterator`, `ListShards` and `ListStreams` on the stream, and `kms:Decrypt` on the key of an encrypted stream. Add `kinesis = "https://127.0.0.1:9297"` to the provider's `endpoints` (see [terraform.md](terraform.md)).

## 5. In the console
- **Data streams** (`/kinesis`, epic 19): every stream with its status, mode, open shards, retention and key.
- **Stream** (`/kinesis/stream?name=`): details; **Put record** (partition key, data, optional explicit hash key; each put shows its shard and sequence number); **Read records** (a shard and a start position, at most 100 records; **Read more** goes on from the shard iterator the read returned, as a consumer does, and a closed shard read to its end names its children; a sequence number in the results starts a replay from it); the shards with their parents and hash key ranges; Lambda triggers; enhanced fan-out consumers; tags. **Edit** sets the shard count (provisioned only) and the retention, retention first.
- A function's page lists its stream mappings ([lambda.md](lambda.md)).

- **Architecture designer:** the **Kinesis data stream** kind (`stream`). Options: capacity mode (On-demand or Provisioned), shards (1–10, provisioned only) and retention (24–8,760 hours). Defaults: on-demand, 1 shard, 24 hours. A stream sits outside the VPC.
  - **Its Terraform:** `aws_kinesis_stream` with its name, `retention_period` (always written), `shard_count` (provisioned only) and `stream_mode_details`; with a key, `encryption_type = "KMS"` and `kms_key_id`. Without a key it isn't encrypted.
  - **Connections:** instances, groups and functions **put records** in a stream (an IAM statement for `kinesis:DescribeStreamSummary`, `ListShards`, `PutRecord` and `PutRecords` on it). A stream **triggers** functions (an event source mapping from `LATEST`, batches of 100, made after the function's policy; the role may read the stream, as above). A stream **encrypts with** a KMS key: then the roles that put records may `kms:Decrypt` and `kms:GenerateDataKey` with it, and a triggered function may `kms:Decrypt`. A parameter can hold its name.
  - **Checks:** a function in the VPC that uses a stream, in a design without a NAT gateway, gets the same warning as for queues and tables: it works in the emulator, AWS needs a NAT gateway or a VPC endpoint.
- **Resources by tag:** read from Kinesis (`ListStreams`, then `ListTagsForStream` page by page), since the tagging API leaves streams out. The ID and name are the stream's name; the ARN is `StreamARN`.
- **Diagram:** an analytics tile (purple, as AWS's analytics icons), outside the VPC. A **triggers** line to each function, from `ListEventSourceMappings`. An **encrypts with** line to a tagged key, when `DescribeStreamSummary` says `EncryptionType: KMS`.
- **Open as a design:** the stream's fact is its mode (`ON_DEMAND` → on-demand, `PROVISIONED` → provisioned), its open shards and its retention hours (`DescribeStreamSummary`). An on-demand stream reports 4 shards in the emulator; its fact says 0 shards, since on-demand manages them, and the design writes 1, which on-demand doesn't use. More than 10 provisioned shards become 10, with a note. Event source mappings become **triggers** connections. A role statement that allows `kinesis:PutRecord`, `kinesis:PutRecords` or `kinesis:*` on the stream becomes a **puts records** connection; reading the stream that triggers a function doesn't. A parameter whose value is the stream's name refers to it.
- **Cost tab:** at us-east-1 prices, with a month of 730 hours:
  - **Provisioned:** shards × 730 shard-hours at $0.015. Retention past 24 hours adds shards × 730 extended shard-hours at $0.020. Per use: PUT payload units of 25 KB ($0.014 per million), and past 7 days (168 hours) long-term retention per GB-month ($0.023).
  - **On-demand:** 730 stream-hours at $0.04 ($29.20). Per use: data written ($0.08 per GB), retention past 24 hours ($0.10 per GB-month), and past 7 days long-term retention per GB-month.
  - Measured on the design stack: 2 shards kept 200 hours cost $21.90 + $29.20 = $51.10 a month before use; an on-demand stream kept 48 hours, $29.20.

## 6. Practical rules
1. Use the emulator to check a stream's mode, shards, retention, encryption, and that records go in and come out with `GetRecords` from any position, through resharding.
2. A consumer keeps the `NextShardIterator` (or the last sequence number it processed), never a new `LATEST` iterator.
3. Don't test Lambda consumers here: event source mappings don't deliver. Test them on AWS.
4. Read streams with `ListStreams` and `ListTagsForStream`, not the tagging API.
5. A stream is billed by the hour even when idle: on AWS, destroy what you don't use.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon Kinesis Data Streams developer guide](https://docs.aws.amazon.com/streams/latest/dev/), [Lambda with Kinesis](https://docs.aws.amazon.com/lambda/latest/dg/with-kinesis.html), [Kinesis Data Streams pricing](https://aws.amazon.com/kinesis/data-streams/pricing/)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
