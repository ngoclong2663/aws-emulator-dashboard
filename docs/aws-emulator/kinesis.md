# Amazon Kinesis Data Streams in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

**Measured, works; not in the console or the designer yet.**

## 1. In one minute
A Kinesis **data stream** is an ordered log of records that several consumers read, each at its own pace.

- A stream is split into **shards**. A record's **partition key** picks its shard; records of one key stay in order.
- Consumers read a shard from a position: `TRIM_HORIZON` (the oldest record), `LATEST`, or a sequence number. Records stay for the **retention period** (24 hours by default), whether read or not.
- **On-demand** streams manage their shards themselves; **provisioned** streams have the shard count you set.

## 2. How the API works
AWS JSON protocol (`X-Amz-Target: Kinesis_20131202.<Operation>`), under the service name `kinesis`.

| Group | Operations |
|---|---|
| Streams | `CreateStream`, `DescribeStreamSummary`, `ListStreams`, `ListShards`, `DeleteStream` |
| Writing | `PutRecord`, `PutRecords` |
| Reading | `GetShardIterator`, `GetRecords` |
| Tags | `AddTagsToStream`, `ListTagsForStream`, `RemoveTagsFromStream` |

## 3. What AWS Emulator gives you

| Area | Result (measured) |
|---|---|
| Terraform | `aws_kinesis_stream` (`stream_mode = "ON_DEMAND"`) applies in 20 s, re-plans with **no changes**, and destroys in 10 s. Provider 5.x calls it `aws_kinesis_stream` (there is no `aws_kinesis_data_stream`) |
| Stream | `ACTIVE`, `ON_DEMAND`, **4 open shards**, 24 hours of retention |
| Writing | `put-record` returns the shard and a sequence number. Partition key `a` went to `shardId-000000000000`, key `b` to `shardId-000000000002` |
| Reading | `get-records` from `TRIM_HORIZON` on each shard returned each record from its own shard |
| Tags | `list-tags-for-stream` returns them. **The tagging API doesn't find streams** ([tagging.md](tagging.md)) |

Known gaps:
- Not measured: provisioned streams and resharding, `PutRecords`, enhanced fan-out consumers, a Lambda function triggered by a stream, encryption, Kinesis Data Firehose.

## 4. Using it
```bash
aws kinesis describe-stream-summary --stream-name clicks \
  --query 'StreamDescriptionSummary.[StreamStatus,StreamModeDetails.StreamMode,OpenShardCount,RetentionPeriodHours]' --output text
aws kinesis put-record --stream-name clicks --partition-key a --data $(printf 'click-1' | base64)
for S in $(aws kinesis list-shards --stream-name clicks --query 'Shards[].ShardId' --output text); do
  IT=$(aws kinesis get-shard-iterator --stream-name clicks --shard-id $S --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text)
  aws kinesis get-records --shard-iterator $IT --query 'Records[].Data' --output text
done
```

```hcl
resource "aws_kinesis_stream" "k" {
  name = "clicks"
  stream_mode_details { stream_mode = "ON_DEMAND" }
}
```
Add `kinesis = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
Not yet. There is no Kinesis page, no designer kind, and Resources by tag doesn't list streams: the tagging API leaves them out, and the console doesn't read Kinesis.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon Kinesis Data Streams developer guide](https://docs.aws.amazon.com/streams/latest/dev/)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
