## Kinesis Data Streams

For many records per second that several applications read, in order, and may read again.

- A stream has **shards**. Records with the same **partition key** go to the same shard, in order.
- Records stay for 24 hours by default, up to 365 days, and every consumer reads at its own position, so consumers can **replay**.
- Capacity: **provisioned** (per shard: 1 MB or 1,000 records a second in; 2 MB or 2,000 records a second out, shared by every consumer) or **on-demand** (scales by itself).
- Unlike SQS, reading doesn't remove a record: many applications read the same data.
- **Enhanced fan-out** gives each registered consumer its own 2 MB a second per shard, pushed to it, instead of sharing the shard's read limit. Use it when several consumers need low latency.
- `ProvisionedThroughputExceededException` means a **hot shard**: a partition key that too many records share. Fix the key (spread it out), or add shards.
- Records can be up to 10 MiB (since October 2025; older material says 1 MB).

**Amazon MSK** is managed Apache Kafka. Choose it when the requirement names Kafka or existing Kafka clients, and Kinesis otherwise.

```tryit
{
  "title": "Replay a stream from any position",
  "href": "/kinesis/stream?name=course-clicks",
  "steps": [
    {
      "text": "In a shell pointed at the emulator, create a stream with two shards:",
      "code": "aws kinesis create-stream --stream-name course-clicks --shard-count 2"
    },
    "Open `course-clicks`. Put three records with the partition key `user-1` and the data `{\"page\": \"/\"}`, `{\"page\": \"/cart\"}` and `{\"page\": \"/pay\"}`. The page shows that all three went to the same shard.",
    "In **Read records**, pick that shard and start at the **Oldest record**, then press **Read**: the three records, in the order they were put. Press **Read** again: the same three. Reading removes nothing, unlike SQS.",
    "Press the sequence number of the second record, then **Read**: the stream replays from `/cart`. A consumer that crashed starts again from the last sequence number it processed.",
    "Start at **After the newest record (LATEST)** and press **Read**: no records, caught up. Put a fourth record with the key `user-1`, then press **Read more**: it appears.",
    "Press **Edit** and set 4 shards. In **Shards**, the two old shards are now closed and four new ones are open, each naming its parent. Read the shard that held `user-1`'s records from its oldest record, pressing **Read more** until it stops: the four records are still there, and the page says the shard is read to its end and names the child shards to go on with."
  ],
  "note": "The emulator really keeps records and serves every start position. It takes records up to 1 MiB, the old limit (AWS takes up to 10 MiB since October 2025), and a Lambda trigger on a stream delivers nothing there."
}
```

## Amazon Data Firehose

Formerly Kinesis Data Firehose. It delivers streaming data to a destination with no consumer code: S3, Redshift, OpenSearch, Splunk, HTTP endpoints.

- It **buffers** by size or time, so it's near real time, not real time.
- Sources: direct `PUT` calls, a Kinesis data stream, MSK, CloudWatch Logs and others.
- It can transform records with a Lambda function, and convert JSON to **Parquet or ORC** on the way to S3, using a schema in the Glue Data Catalog.
- It can back up records that failed to deliver (or all records) to S3.
- One destination per Firehose stream. No replay and no custom consumers: it's a delivery pipe, not a stream you read.

## Amazon MQ

Managed Apache ActiveMQ or RabbitMQ brokers. It's the answer when an existing application speaks JMS, AMQP, MQTT, STOMP or OpenWire, and the requirement is to move it to AWS **without rewriting** the messaging code. New applications use SQS and SNS.

- Brokers run on instances in your VPC, so they don't scale like SQS.
- **High availability:** ActiveMQ as an active/standby pair across two Availability Zones with shared storage (clients use the failover transport); RabbitMQ as a three-node cluster across zones. A single-instance broker is down while it restarts.

## Amazon AppFlow

Moves data between SaaS applications (such as Salesforce, Zendesk, Slack, ServiceNow) and AWS (S3, Redshift), on a schedule, on an event or on demand, with mapping and filtering, and no code. The exam's clue: "SaaS data into S3 or Redshift".

*The console has pages for Kinesis Data Streams, and the designer places them: this unit's lab "A clickstream several teams can replay" uses one. Firehose, Amazon MQ and AppFlow don't run in the emulator.*
