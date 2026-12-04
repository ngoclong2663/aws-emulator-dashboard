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

*The console has no page for any of these four, but the designer places Kinesis data streams: this unit's lab "A clickstream several teams can replay" uses one. The emulator really takes and returns records; the other three don't run there.*
