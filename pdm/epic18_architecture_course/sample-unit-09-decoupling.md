# Sample: Unit 9, Decoupling (draft for review)

> Draft content for [epic 18](epic18_architecture_course.md) M1, written from AWS documentation and our measured notes. Fact-checked against AWS docs and What's New posts on 2026-12-04 (three claims corrected, missing exam topics added; sources at the end) ([sqs.md](../../docs/aws-emulator/sqs.md), [eventbridge.md](../../docs/aws-emulator/eventbridge.md), [lambda.md](../../docs/aws-emulator/lambda.md)). Checked on 2026-12-04. Once the format is agreed, it moves to `web/src/features/course/content/saa-c03/units/09-decoupling/` as lesson files, `quiz.json` and a lab file. The console-page names in **Try it** steps are checked against the pages during M1.
>
> **Moved (M1, 2026-12-04):** the lessons and the quiz now live in [web/src/features/course/content/saa-c03/units/09-decoupling/](../../web/src/features/course/content/saa-c03/units/09-decoupling/), which is the copy to edit. The lab moved too (M2): [labs/queue-worker.json](../../web/src/features/course/content/saa-c03/labs/queue-worker.json). This file is kept as the record of the fact-check.

| | |
|---|---|
| Task statements | 2.1 Design scalable and loosely coupled architectures · 3.5 Data ingestion and transformation · 4.2 Cost-optimized compute (polling) |
| Services | SQS, SNS, EventBridge, Kinesis Data Streams, Amazon Data Firehose, Amazon MQ, Amazon MSK (as an alternative), AppFlow, Lambda (as a consumer) |
| Lessons | 9.1 Why decouple · 9.2 SQS · 9.3 SNS and fan-out · 9.4 EventBridge · 9.5 Streams, brokers and AppFlow · 9.6 Choosing |
| Lab | A queue worker that never loses an order |
| Quiz | 12 questions |

---

## 9.1 Why decouple

When one component calls another directly, they share each other's bad days. If the order service writes straight to the database, a sales spike that the database can't absorb turns into failed orders. If the order service calls billing, inventory and email one after another, any one of them being slow makes checkout slow, and adding a fourth means changing the order service.

**Decoupling** puts something in the middle that accepts work now and hands it over later, or to many receivers:

| Problem | Decoupled answer |
|---|---|
| Producers are faster than consumers, in bursts | A **queue** absorbs the burst; consumers work at their own pace (SQS) |
| One event must reach several independent receivers | **Publish/subscribe**: send once, every subscriber gets a copy (SNS, EventBridge) |
| Receivers care about different events | **Routing by content**: rules decide who gets what (EventBridge, SNS filter policies) |
| Many records per second, read by several applications, replayable | A **stream** (Kinesis Data Streams) |

What the exam looks for: when a question says *"must not lose"*, *"spikes"*, *"process later"*, *"independently"* or *"without changing the producer"*, it's almost always asking for one of these.

---

## 9.2 Amazon SQS

A **queue** holds messages until a consumer receives and deletes them. Producers and consumers never talk to each other.

**Standard or FIFO**

| | Standard | FIFO (name ends in `.fifo`) |
|---|---|---|
| Delivery | At least once: a message can now and then arrive twice | Exactly-once processing: duplicates sent within 5 minutes are dropped (by deduplication ID or content hash) |
| Order | Best effort | Strict, **within a message group** (`MessageGroupId`) |
| Throughput | Nearly unlimited | 300 calls a second per API action (3,000 messages with batches of 10); high-throughput mode goes far higher in some Regions |

Groups are how FIFO scales: messages for one customer stay in order, while different customers' groups are processed in parallel.

**The receive cycle.** A consumer receives a message, and the message becomes invisible to others for the **visibility timeout** (default 30 s, 0 to 12 hours). If the consumer deletes it in time, it's done. If not (the consumer crashed, or was slow), it becomes visible again and someone else processes it. **Set the visibility timeout longer than the processing takes**, or messages get processed twice. A consumer that needs more time for one message can extend it with `ChangeMessageVisibility`.

**Settings worth knowing**

| Setting | What it does |
|---|---|
| Retention | How long an unreceived message is kept: 1 minute to 14 days, default 4 days |
| Long polling (`WaitTimeSeconds` 1–20) | A receive waits for a message instead of returning empty at once: fewer empty responses, lower cost |
| Delay (0 to 15 minutes) | New messages stay hidden before their first receive: for the whole queue (delay queue), or per message (message timer, standard queues only) |
| Message size | Up to 1 MiB since August 2025 (older material says 256 KiB). Larger payloads, up to 2 GB, go to S3 with a pointer in the message: the **Extended Client Library** (Java, Python) does this for you |
| Dead-letter queue | After `maxReceiveCount` failed receives, a message moves to another queue for inspection, and can be **redriven** back later. It must be the same type (FIFO with FIFO). Give it a longer retention than the source: a standard queue's message keeps its original enqueue time (a FIFO message's is reset when it moves) |

**Scaling the consumers.** With EC2 consumers, an Auto Scaling group scales on queue depth, best as *backlog per instance* (messages visible ÷ instances). With Lambda, an **event source mapping** polls the queue and calls the function with batches, scaling up to 1,250 concurrent calls unless you cap it with *maximum concurrency*.
- Set the queue's visibility timeout to at least six times the function's timeout, plus the batching window. Lambda refuses a mapping whose function timeout is longer than the visibility timeout.
- Turn on **partial batch responses** (`ReportBatchItemFailures`), so one bad message doesn't send the whole batch back.
- Give the dead-letter queue a `maxReceiveCount` of at least 5, so a throttled call isn't mistaken for a bad message.

**Who may send.** A queue has an access policy. Another AWS service (SNS, S3, EventBridge) can deliver if that policy allows its service principal, ideally limited with `aws:SourceArn` to the one topic, bucket or rule. EventBridge can instead use an IAM role set on the rule's target (9.4).

**Encryption.** New queues are encrypted at rest by default with SQS-managed keys (SSE-SQS). With SSE-KMS you choose a KMS key. **Trap:** a service that sends to an SSE-KMS queue (SNS, S3, EventBridge) needs a *customer managed* key whose key policy lets that service use it. The AWS managed key `aws/sqs` can't be given to them. In transit, every call uses HTTPS. A policy can refuse calls that don't (`aws:SecureTransport`).

> **Try it (SQS page)**
> 1. Create `course-orders-dlq`, then `course-orders` with `course-orders-dlq` as its dead-letter queue and a maximum of 2 receives.
> 2. Send a message to `course-orders`. Receive it and don't delete it. The counts show it **in flight**.
> 3. Receive it again after the visibility timeout. After the second failed receive it moves to `course-orders-dlq`.
> 4. On `course-orders-dlq`, start a redrive: the message goes back to `course-orders`.
>
> This is real behaviour in the emulator: counts are exact and immediate, and the move to the dead-letter queue happens as on AWS.

---

## 9.3 Amazon SNS and fan-out

A **topic** pushes each published message to every subscriber at once. Subscribers can be SQS queues, Lambda functions, HTTP/S endpoints, email, SMS, mobile push and Firehose streams.

A standard topic doesn't hold messages for anyone to pull later: it pushes, retries by its delivery policy (for SQS and Lambda subscribers, for days), and can send what still fails to the **subscription's** dead-letter queue. That's why the classic pattern is **fan-out**: SNS topic → one SQS queue per consumer. Each consumer gets its own durable copy and its own pace, and a new consumer is a new subscription, with no change to the publisher.

- **Filter policies** on a subscription let it receive only matching messages (by message attributes or by body), so one topic serves many consumers without each one throwing most messages away.
- **FIFO topics** keep order and drop duplicates. Only SQS queues subscribe to them, FIFO or standard (a standard queue loses the order and deduplication). A FIFO topic can also **archive** messages for up to 365 days and replay them to a subscriber.
- **The queue's access policy** must allow `sns.amazonaws.com` to send, limited to the topic's ARN (and an SSE-KMS queue needs a customer managed key, as in 9.2).

Fan-out and S3: an S3 event notification goes to one destination per event type and prefix. To send the same "object created" event to several consumers, notify an SNS topic (or EventBridge) and fan out from there.

---

## 9.4 Amazon EventBridge

An **event bus** receives events and **rules** route them. Each rule has an **event pattern** (match on any field: `source`, `detail-type`, values in `detail`, prefixes, numbers, `anything-but`…) and up to 5 **targets**: queues, functions, topics, Step Functions, other buses, API destinations (any HTTPS endpoint).

| Bus | Events from |
|---|---|
| Default | AWS services (an EC2 state change, an S3 object created when turned on, API calls recorded by CloudTrail) |
| Custom | Your applications (`PutEvents`) |
| Partner | SaaS providers |

- **Schedules:** EventBridge Scheduler runs a target on a `cron`, a `rate` or once at a time. It's the managed answer to "run this every night" without a server.
- **Archive and replay:** keep events and send them again to the bus, for example after fixing a bug in a consumer.
- **Input transformer:** reshape the event before the target sees it.
- **Cross-account:** a bus's resource policy lets other accounts put events on it.
- **Schema registry:** EventBridge can discover the shape of events on a bus and generate code bindings for them.
- **Pipes:** a point-to-point integration with no code: one source (SQS, Kinesis, DynamoDB Streams, MSK…) → optional filter → optional enrichment (a function, an API) → one target. Use it where you'd otherwise write a function only to move data from a queue or stream to a target.
- **Permission to deliver.** For a queue, topic or function, EventBridge uses either an **IAM role set on the rule's target**, or the target's **resource-based policy** (a queue policy for `events.amazonaws.com`, a function permission) when no role is set. Without either, the rule matches and nothing arrives. The sender gets no error: only the rule's `FailedInvocations` metric shows it, and a dead-letter queue on the target keeps the events.

**A newer bus (2026).** In September 2026 AWS added an enhanced custom event bus, with *subscribers* in place of rules, strict ordering and built-in retention. The bus described here is now called *Custom event bus – classic*. The exam guide predates the new one, so this unit teaches rules and targets.

**EventBridge or SNS?** EventBridge when routing depends on the content of the event, when the events come from AWS services or SaaS, or when you want schedules, archive and replay. SNS when one message must reach many subscribers fast, including email, SMS or mobile push.

> **Try it (EventBridge page)**
> 1. Create a custom bus `course-shop` and a rule `new-orders` with the pattern `{ "source": ["course.shop"], "detail-type": ["OrderPlaced"] }`, targeting `course-orders`.
> 2. Send a test event with that source and detail type. The page shows which rules matched.
> 3. Look at `course-orders`: has the message arrived? If not, the page says why: the queue's access policy doesn't allow `events.amazonaws.com`. Add the policy, send again, and it arrives. (A role on the target is the other way; this step uses the policy.)
>
> The emulator checks these permissions as AWS does, so this failure is the real one.

---

## 9.5 Streams, brokers and AppFlow

**Kinesis Data Streams** is for many records per second that several applications read, in order, and may read again.

- A stream has **shards**. Records with the same **partition key** go to the same shard, in order.
- Records stay for 24 hours by default, up to 365 days, and every consumer reads at its own position, so consumers can **replay**.
- Capacity: **provisioned** (per shard: 1 MB or 1,000 records a second in; 2 MB or 2,000 records a second out, shared by every consumer) or **on-demand** (scales by itself).
- Unlike SQS, reading doesn't remove a record: many applications read the same data.
- **Enhanced fan-out** gives each registered consumer its own 2 MB a second per shard, pushed to it, instead of sharing the shard's read limit. Use it when several consumers need low latency.
- `ProvisionedThroughputExceededException` means a **hot shard**: a partition key that too many records share. Fix the key (spread it out), or add shards.
- Records can be up to 10 MiB (since October 2025; older material says 1 MB).
- **Amazon MSK** is managed Apache Kafka. Choose it when the requirement names Kafka or existing Kafka clients, and Kinesis otherwise.

**Amazon Data Firehose** (formerly Kinesis Data Firehose) delivers streaming data to a destination with no consumer code: S3, Redshift, OpenSearch, Splunk, HTTP endpoints.

- It **buffers** by size or time, so it's near real time, not real time.
- Sources: direct `PUT` calls, a Kinesis data stream, MSK, CloudWatch Logs and others.
- It can transform records with a Lambda function, and convert JSON to **Parquet or ORC** on the way to S3, using a schema in the Glue Data Catalog.
- It can back up records that failed to deliver (or all records) to S3.
- One destination per Firehose stream. No replay and no custom consumers: it's a delivery pipe, not a stream you read.

**Amazon MQ** runs managed Apache ActiveMQ or RabbitMQ brokers. It's the answer when an existing application speaks JMS, AMQP, MQTT, STOMP or OpenWire, and the requirement is to move it to AWS **without rewriting** the messaging code. New applications use SQS and SNS.
- Brokers run on instances in your VPC, so they don't scale like SQS.
- **High availability:** ActiveMQ as an active/standby pair across two Availability Zones with shared storage (clients use the failover transport); RabbitMQ as a three-node cluster across zones. A single-instance broker is down while it restarts.

**Amazon AppFlow** moves data between SaaS applications (such as Salesforce, Zendesk, Slack, ServiceNow) and AWS (S3, Redshift), on a schedule, on an event or on demand, with mapping and filtering, and no code. The exam's clue: "SaaS data into S3 or Redshift".

---

## 9.6 Choosing

| Requirement | Choose |
|---|---|
| Buffer work, each message processed once, consumers scale independently | SQS standard |
| Same, plus order per key and no duplicates | SQS FIFO, `MessageGroupId` = the key |
| Keep messages that keep failing | A dead-letter queue (SQS, SNS subscription, EventBridge target) |
| Know what happened to a Lambda function's asynchronous calls | **Destinations**: on success and on failure, to SQS, SNS, EventBridge or another function, with the event and the result. A dead-letter queue keeps only failed events |
| One message, many independent consumers | SNS → SQS fan-out, or EventBridge with a rule per consumer |
| Route by content, AWS service events, SaaS events | EventBridge |
| Run on a schedule, no server | EventBridge Scheduler |
| High-volume stream, several readers, ordered per key, replay | Kinesis Data Streams (enhanced fan-out for several low-latency readers) |
| Same, but the application already uses Kafka | Amazon MSK |
| Move data from a queue or stream to a target, with no code | EventBridge Pipes |
| Land streaming data in S3 / Redshift / OpenSearch with the least work | Amazon Data Firehose |
| Move an app that uses JMS or AMQP without code changes | Amazon MQ |
| SaaS data into S3 or Redshift, no code | Amazon AppFlow |

---

## Lab: A queue worker that never loses an order

**Scenario.** A shop takes orders on a web tier behind a load balancer. During sales, orders arrive faster than they can be processed, and the team has lost orders when processing failed. Design it so that:

| Requirement | Check |
|---|---|
| Customers reach the shop through a public load balancer that forwards to the web tier | `has: balancer (internet-facing)`, `connected: balancer → instance` |
| The web servers aren't reachable from the internet directly | `option: instance.public = false` |
| The web tier hands each order to a queue instead of processing it | `connected: instance → queue` |
| An order that keeps failing is kept for inspection, not lost | `option: queue.deadLetter = true` |
| A function processes the queue and writes orders to a table | `connected: queue → function`, `connected: function → table` |
| The web tier never writes orders to the table itself | `notConnected: instance → table` |
| The design has no problems | `noProblems` |
| It costs at most $40 a month (with AWS credentials) | `costAtMost: 40` |

**Then:** download the Terraform, `make tf-apply TF_DIR=design-<name>`, and press **Check my deployed stack**. The same checks run on what the emulator holds.

**Solution notes (shown after passing).** One `t3.micro` behind an internet-facing load balancer, a standard queue with a dead-letter queue, a function triggered by the queue, an on-demand table. About $32 a month in us-east-1: the load balancer and its two public IPv4 addresses are most of it. The queue, function and on-demand table cost only per use. A second web instance in the other zone would add resilience, for about $8 more.

**Discuss:** why not FIFO here? (Nothing in the scenario needs strict order, and standard queues scale without limits.) Why not have the web tier call the function directly? (A synchronous call fails when the function is throttled or failing. The queue keeps the order until it succeeds.)

---

## Quiz (12 questions)

Each explanation follows the course's test format: what the question is really about, then **CORRECT** for each right option and **INCORRECT** with a reason for each wrong one, then references. On the test page it opens from **View explanation**.

**9-01** · Domain 2 · 2.1 · SQS
An e-commerce site writes each order straight to a relational database. During flash sales, the database can't keep up and orders fail. Orders may be processed a few minutes late, but none may be lost. What should a solutions architect do?

- A. Move the database to a larger instance class before each sale.
- **B. Send orders to an SQS queue and have workers write them to the database at a steady rate.** ✔
- C. Publish orders to an SNS topic with the database as a subscriber.
- D. Send orders to Amazon Data Firehose with the database as the destination.

> **Explanation.** "May be processed late, but none may be lost" asks for a buffer between a bursty producer and a slower consumer: a queue. The queue keeps each order until a worker has written it and deleted the message.
> - **CORRECT:** "Send orders to an SQS queue…" is the correct answer. The queue absorbs the burst, and the workers write at the rate the database can take.
> - **INCORRECT:** "Move the database to a larger instance class…" is incorrect. It costs more all the time and still fails on a spike larger than planned.
> - **INCORRECT:** "Publish orders to an SNS topic…" is incorrect. A standard topic doesn't hold messages for a consumer to pull later, and a database can't be an SNS subscriber.
> - **INCORRECT:** "Send orders to Amazon Data Firehose…" is incorrect. Firehose doesn't deliver to RDS. Its destinations include S3, Redshift, OpenSearch and HTTP endpoints.
> - **References:** [SQS: what it is](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html) · [Firehose destinations](https://docs.aws.amazon.com/firehose/latest/dev/create-destination.html)

**9-02** · Domain 2 · 2.1 · SQS
A worker takes up to 4 minutes to process a message from a standard SQS queue that has default settings. The team sees many messages processed twice. What is the most likely cause and fix?

- A. Short polling returns duplicates; turn on long polling.
- **B. The visibility timeout (30 seconds) is shorter than the processing time; set it above 4 minutes.** ✔
- C. Standard queues deliver every message twice; switch to a FIFO queue.
- D. Messages arrive too fast; add a 4-minute delay to the queue.

> **Explanation.** A received message is hidden only for the visibility timeout, 30 seconds by default. If it isn't deleted by then, it becomes visible again and another worker takes it.
> - **CORRECT:** "The visibility timeout (30 seconds) is shorter than the processing time…" is the correct answer. Set the timeout above the longest processing time, or extend it per message with `ChangeMessageVisibility`.
> - **INCORRECT:** "Short polling returns duplicates…" is incorrect. Long polling reduces empty receives, not duplicates.
> - **INCORRECT:** "Standard queues deliver every message twice…" is incorrect. Duplicates on standard queues are occasional, and a FIFO message would also come back when its visibility timeout ends.
> - **INCORRECT:** "Messages arrive too fast; add a 4-minute delay…" is incorrect. A delay only hides a message before its first receive.
> - **References:** [Visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)

**9-03** · Domain 4 · 4.2 · SQS
Consumers poll an SQS queue in a tight loop. The queue is empty most of the day, and the SQS bill is mostly empty receives. Which change lowers the cost with the least effort?

- A. Poll more often, with a smaller batch size.
- **B. Set the receive wait time to 20 seconds (long polling).** ✔
- C. Add a delivery delay of 15 minutes to the queue.
- D. Increase the visibility timeout to 12 hours.

> **Explanation.** Every receive call is billed, empty or not. Long polling makes a receive wait for a message instead of returning at once.
> - **CORRECT:** "Set the receive wait time to 20 seconds (long polling)" is the correct answer. A receive waits up to 20 seconds, so there are far fewer empty, billed requests. It's one queue setting.
> - **INCORRECT:** "Poll more often…" is incorrect. It makes more requests, so it costs more.
> - **INCORRECT:** "Add a delivery delay of 15 minutes…" is incorrect. It delays real messages and doesn't reduce polling.
> - **INCORRECT:** "Increase the visibility timeout…" is incorrect. It changes what happens after a receive, not how often consumers poll.
> - **References:** [Short and long polling](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html)

**9-04** · Domain 2 · 2.1 · SQS FIFO
Payment instructions must be processed in the order they were made **for each customer account**, with no duplicate processing. Thousands of accounts are active at once, and throughput matters. Which design meets these requirements?

- A. A standard queue, with sequence numbers that the consumer uses to reorder messages.
- B. A FIFO queue where every message uses the same message group ID.
- **C. A FIFO queue where the message group ID is the account ID.** ✔
- D. A standard SNS topic with one subscription per account.

> **Explanation.** A FIFO queue keeps order within a message group, and groups are processed in parallel. So the group ID should be the thing whose order matters: here, the account.
> - **CORRECT:** "A FIFO queue where the message group ID is the account ID" is the correct answer. Each account's payments stay in order, duplicates are dropped, and thousands of accounts run in parallel.
> - **INCORRECT:** "A standard queue, with sequence numbers…" is incorrect. It pushes ordering and deduplication into your own code, and standard queues can deliver a message twice.
> - **INCORRECT:** "A FIFO queue where every message uses the same message group ID" is incorrect. It keeps the order but processes one message at a time for the whole queue, so throughput collapses.
> - **INCORRECT:** "A standard SNS topic with one subscription per account" is incorrect. It neither orders nor deduplicates, and one subscription per account doesn't scale.
> - **References:** [FIFO queue message ordering](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-understanding-logic.html) · [Exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)

**9-05** · Domain 2 · 2.1 · SNS, EventBridge, SQS · *Select TWO*
When an order is placed, the inventory, billing and analytics services must each process it independently and at their own pace. More services will be added later without changing the order service. Which **two** solutions meet these requirements?

- **A. Publish to an SNS topic, with one SQS queue per service subscribed to it.** ✔
- B. Send each order to one SQS queue that all three services poll.
- **C. Put events on an EventBridge bus, with one rule per service that targets that service's SQS queue.** ✔
- D. Have the order service call each service's API in turn.
- E. Send orders to one Amazon Data Firehose stream that delivers to the three services.

> **Explanation.** "Each, independently, at their own pace" means each service needs its own copy of every order, kept until it's ready. "Add services without changing the producer" means publish/subscribe.
> - **CORRECT:** "Publish to an SNS topic, with one SQS queue per service…" is a correct answer. This is fan-out: each queue holds its service's copy, and a new service is a new subscription.
> - **CORRECT:** "Put events on an EventBridge bus, with one rule per service…" is a correct answer. Each rule copies the event to its service's queue, and a new service is a new rule.
> - **INCORRECT:** "Send each order to one SQS queue that all three services poll" is incorrect. Each message goes to only one consumer, so each service would see only some of the orders.
> - **INCORRECT:** "Have the order service call each service's API in turn" is incorrect. It couples the order service to every receiver, which is the problem being solved.
> - **INCORRECT:** "Send orders to one Amazon Data Firehose stream…" is incorrect. A Firehose stream has one destination.
> - **References:** [SNS fan-out to SQS](https://docs.aws.amazon.com/sns/latest/dg/sns-sqs-as-subscriber.html) · [EventBridge rules](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rules.html)

**9-06** · Domain 2 · 2.1 · SQS
A few malformed messages fail every time and are retried until the retention period ends, wasting consumer time. The team wants to stop retrying a message after 5 attempts and keep it for inspection. What should they do?

- A. Lower the queue's retention period to 5 minutes.
- **B. Add a dead-letter queue with a maximum receive count of 5.** ✔
- C. Set the visibility timeout to 0 so that failed messages return faster.
- D. Purge the queue when failures are seen.

> **Explanation.** "Stop retrying after N attempts and keep the message" is what a dead-letter queue is for.
> - **CORRECT:** "Add a dead-letter queue with a maximum receive count of 5" is the correct answer. After 5 receives without a delete, SQS moves the message to the dead-letter queue, where it can be inspected and redriven later.
> - **INCORRECT:** "Lower the queue's retention period…" is incorrect. It deletes good messages too, and keeps nothing for inspection.
> - **INCORRECT:** "Set the visibility timeout to 0…" is incorrect. It retries faster, which makes it worse.
> - **INCORRECT:** "Purge the queue…" is incorrect. It deletes every message, good ones included.
> - **References:** [Dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)

**9-07** · Domain 3 · 3.5 · Kinesis Data Streams
Thousands of devices send clickstream events. Three applications must each read every event in real time, in order for each user session, and the team must be able to reprocess the last 3 days after fixing a bug. Which service meets these requirements?

- A. An SQS standard queue that the three applications poll.
- **B. Kinesis Data Streams with the session ID as the partition key and retention raised to at least 3 days.** ✔
- C. Amazon Data Firehose delivering to S3.
- D. An SNS standard topic with the three applications subscribed.

> **Explanation.** Several readers of the same data, order per key, and replay together point to a stream. Reading a stream doesn't remove records.
> - **CORRECT:** "Kinesis Data Streams with the session ID as the partition key…" is the correct answer. Records with the same key stay in order in one shard, each application reads at its own position, and raising retention (24 hours by default, up to 365 days) allows replay.
> - **INCORRECT:** "An SQS standard queue…" is incorrect. Each message goes to one consumer, order isn't kept, and messages can't be replayed.
> - **INCORRECT:** "Amazon Data Firehose delivering to S3" is incorrect. It's near real time and has no consumers to read from.
> - **INCORRECT:** "An SNS standard topic…" is incorrect. A standard topic neither keeps order nor allows replay.
> - **References:** [Kinesis Data Streams quotas and limits](https://docs.aws.amazon.com/streams/latest/dev/service-sizes-and-limits.html)

**9-08** · Domain 3 · 3.5 · Amazon Data Firehose
Application logs arrive as a stream of JSON records. They must be stored in S3 as Parquet for Athena, a few minutes of delay is acceptable, and the team wants the least operational overhead. What should a solutions architect recommend?

- A. Kinesis Data Streams, with a consumer application on EC2 that writes Parquet files to S3.
- **B. Amazon Data Firehose with record format conversion to Parquet and S3 as the destination.** ✔
- C. An SQS queue and a Lambda function that writes one Parquet file per message.
- D. An Amazon EMR cluster that reads the logs and writes Parquet every few minutes.

> **Explanation.** "A few minutes of delay is fine" plus "least operational overhead" plus "into S3" is Firehose's job description.
> - **CORRECT:** "Amazon Data Firehose with record format conversion to Parquet…" is the correct answer. Firehose buffers, converts JSON to Parquet with a schema from the Glue Data Catalog, and writes to S3, with no code to run.
> - **INCORRECT:** "Kinesis Data Streams, with a consumer application on EC2…" is incorrect. It works, but adds servers and code to run.
> - **INCORRECT:** "An SQS queue and a Lambda function…" is incorrect. One file per message makes very many small files, which is bad for Athena, and it's code to maintain.
> - **INCORRECT:** "An Amazon EMR cluster…" is incorrect. It works, but a cluster is much more to run than a managed delivery stream.
> - **References:** [Converting the input record format](https://docs.aws.amazon.com/firehose/latest/dev/record-format-conversion.html)

**9-09** · Domain 2 · 2.1 · EventBridge Scheduler
A Lambda function must run every night at 02:00 UTC. Which solution has the least operational overhead?

- A. An EC2 instance with a cron job that invokes the function.
- **B. An EventBridge Scheduler schedule with a cron expression that targets the function.** ✔
- C. An SQS queue whose messages are delayed by 24 hours.
- D. A Step Functions state machine that waits 24 hours in a loop.

> **Explanation.** "Run on a schedule" with "least operational overhead" means a managed scheduler, with nothing to keep running.
> - **CORRECT:** "An EventBridge Scheduler schedule with a cron expression…" is the correct answer. A managed schedule, with no server or loop to run.
> - **INCORRECT:** "An EC2 instance with a cron job…" is incorrect. It adds an instance to patch and pay for.
> - **INCORRECT:** "An SQS queue whose messages are delayed by 24 hours" is incorrect. The maximum SQS delay is 15 minutes.
> - **INCORRECT:** "A Step Functions state machine that waits 24 hours in a loop" is incorrect. It works, but an execution can run at most a year (and 25,000 history events), so the loop must be restarted, and it's more to maintain.
> - **References:** [EventBridge Scheduler](https://docs.aws.amazon.com/scheduler/latest/UserGuide/what-is-scheduler.html) · [SQS message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) · [Step Functions quotas](https://docs.aws.amazon.com/step-functions/latest/dg/service-quotas.html)

**9-10** · Domain 1 · 1.2 · EventBridge, SQS
An EventBridge rule targets an SQS queue, with no role set on the target. The rule's metrics show matched events and a rising `FailedInvocations` count, and no messages reach the queue. What is the most likely fix?

- A. Attach an IAM role to the SQS queue.
- **B. Add a statement to the queue's access policy that lets `events.amazonaws.com` call `sqs:SendMessage`, limited to the rule's ARN.** ✔
- C. Turn on long polling on the queue.
- D. Change the queue to a FIFO queue.

> **Explanation.** The rule matches, but delivery fails. With no role on the target, EventBridge may send to the queue only if the queue's resource-based policy allows it.
> - **CORRECT:** "Add a statement to the queue's access policy…" is the correct answer. It allows the EventBridge service to send, and the `aws:SourceArn` condition limits that to this one rule.
> - **INCORRECT:** "Attach an IAM role to the SQS queue" is incorrect. A queue doesn't take a role. (A role set on the rule's *target* would be the other fix.)
> - **INCORRECT:** "Turn on long polling" is incorrect. It affects receiving, not delivery.
> - **INCORRECT:** "Change the queue to a FIFO queue" is incorrect. It changes nothing about permissions, and a FIFO target would also need a message group ID.
> - **References:** [Resource-based policies for EventBridge](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-use-resource-based.html) · [Troubleshooting EventBridge](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-troubleshooting.html)
> - *Try it in 9.4 shows this failure in the emulator.*

**9-11** · Domain 2 · 2.1 · Amazon MQ
A company is moving an on-premises application to AWS. It uses Apache ActiveMQ through JMS, and the team can't change the messaging code. They want a managed service. What should they use?

- A. Amazon SQS
- B. Amazon SNS
- **C. Amazon MQ** ✔
- D. Kinesis Data Streams

> **Explanation.** "Existing broker, standard protocol, no code changes" points to Amazon MQ.
> - **CORRECT:** "Amazon MQ" is the correct answer. It runs managed ActiveMQ (and RabbitMQ) brokers that speak JMS, so the application doesn't change.
> - **INCORRECT:** "Amazon SQS", "Amazon SNS" and "Kinesis Data Streams" are incorrect. Each has its own API, so the application's messaging code would have to be rewritten.
> - **References:** [Amazon MQ FAQ](https://aws.amazon.com/amazon-mq/faqs/)

**9-12** · Domain 2 · 2.1 · Lambda, SQS
A Lambda function processes an SQS queue in batches of 10. When one message in a batch fails, the whole batch returns to the queue, and the 9 messages that succeeded are processed again. How should this be fixed **without reducing the batch size**?

- A. Increase the function's timeout.
- **B. Turn on partial batch responses (`ReportBatchItemFailures`) and return the IDs of the failed messages.** ✔
- C. Lower the queue's visibility timeout so the batch returns faster.
- D. Make the queue a FIFO queue.

> **Explanation.** By default a batch succeeds or fails as a whole. Partial batch responses let the function say which messages failed.
> - **CORRECT:** "Turn on partial batch responses…" is the correct answer. Only the failed messages become visible again; the others are deleted.
> - **INCORRECT:** "Increase the function's timeout" is incorrect. It doesn't help a message that fails for a reason other than time.
> - **INCORRECT:** "Lower the queue's visibility timeout…" is incorrect. It retries sooner but still retries the whole batch, and a visibility timeout shorter than the function's run causes more duplicates.
> - **INCORRECT:** "Make the queue a FIFO queue" is incorrect. It keeps order, and a failure still returns the batch.
> - **References:** [Handling errors for an SQS event source](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-errorhandling.html)

---

## Sources (checked 2026-12-04)
- SQS: [quotas for messages](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html), [FIFO exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html), [dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html), [server-side encryption](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-server-side-encryption.html), [1 MiB messages (2025)](https://aws.amazon.com/about-aws/whats-new/2025/08/amazon-sqs-max-payload-size-1mib)
- Lambda with SQS: [configuring the event source mapping](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html), [async destinations](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-retain-records.html)
- SNS: [destinations](https://docs.aws.amazon.com/sns/latest/dg/sns-event-destinations.html), [dead-letter queues](https://docs.aws.amazon.com/sns/latest/dg/sns-dead-letter-queues.html), [filter policy scope](https://docs.aws.amazon.com/sns/latest/dg/sns-message-filtering-scope.html), [FIFO archive and replay](https://docs.aws.amazon.com/sns/latest/dg/fifo-message-archiving-replay.html), [FIFO topics to standard queues (2023)](https://aws.amazon.com/about-aws/whats-new/2023/09/amazon-sns-fifo-topics-message-delivery-sqs-standard-queues)
- S3: [event notification filtering](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-filtering.html)
- EventBridge: [quotas](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-quota.html), [resource-based policies and execution roles](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-use-resource-based.html), [troubleshooting](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-troubleshooting.html), [Pipes](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-pipes.html), [Scheduler](https://docs.aws.amazon.com/scheduler/latest/UserGuide/what-is-scheduler.html), [enhanced custom buses (2026)](https://aws.amazon.com/about-aws/whats-new/2026/09/eventbridge-relaunches-custom-event-buses/)
- Kinesis and Firehose: [Data Streams limits](https://docs.aws.amazon.com/streams/latest/dev/service-sizes-and-limits.html), [enhanced fan-out](https://docs.aws.amazon.com/streams/latest/dev/enhanced-consumers.html), [10 MiB records (2025)](https://aws.amazon.com/about-aws/whats-new/2025/10/amazon-kinesis-data-streams-10x-larger-record-sizes), [Firehose destinations](https://docs.aws.amazon.com/firehose/latest/dev/create-destination.html)
- Amazon MQ: [broker architecture](https://docs.aws.amazon.com/amazon-mq/latest/developer-guide/amazon-mq-broker-architecture.html), [FAQ](https://aws.amazon.com/amazon-mq/faqs/); MSK: [what is MSK](https://docs.aws.amazon.com/msk/latest/developerguide/what-is-msk.html)
- Step Functions: [quotas](https://docs.aws.amazon.com/step-functions/latest/dg/service-quotas.html)
