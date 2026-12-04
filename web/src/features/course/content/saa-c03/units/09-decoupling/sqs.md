A **queue** holds messages until a consumer receives and deletes them. Producers and consumers never talk to each other.

## Standard or FIFO

| | Standard | FIFO (name ends in `.fifo`) |
|---|---|---|
| Delivery | At least once: a message can now and then arrive twice | Exactly-once processing: duplicates sent within 5 minutes are dropped (by deduplication ID or content hash) |
| Order | Best effort | Strict, **within a message group** (`MessageGroupId`) |
| Throughput | Nearly unlimited | 300 calls a second per API action (3,000 messages with batches of 10); high-throughput mode goes far higher in some Regions |

Groups are how FIFO scales: messages for one customer stay in order, while different customers' groups are processed in parallel.

## The receive cycle

A consumer receives a message, and the message becomes invisible to others for the **visibility timeout** (default 30 s, 0 to 12 hours). If the consumer deletes it in time, it's done. If not (the consumer crashed, or was slow), it becomes visible again and someone else processes it.

**Set the visibility timeout longer than the processing takes**, or messages get processed twice. A consumer that needs more time for one message can extend it with `ChangeMessageVisibility`.

## Settings worth knowing

| Setting | What it does |
|---|---|
| Retention | How long an unreceived message is kept: 1 minute to 14 days, default 4 days |
| Long polling (`WaitTimeSeconds` 1–20) | A receive waits for a message instead of returning empty at once: fewer empty responses, lower cost |
| Delay (0 to 15 minutes) | New messages stay hidden before their first receive: for the whole queue (delay queue), or per message (message timer, standard queues only) |
| Message size | Up to 1 MiB since August 2025 (older material says 256 KiB). Larger payloads, up to 2 GB, go to S3 with a pointer in the message: the **Extended Client Library** (Java, Python) does this for you |
| Dead-letter queue | After `maxReceiveCount` receives without a delete, a message moves to another queue for inspection, and can be **redriven** back later. It must be the same type (FIFO with FIFO). Give it a longer retention than the source: a standard queue's message keeps its original enqueue time (a FIFO message's is reset when it moves) |

```tryit
{
  "title": "A dead-letter queue, then a redrive",
  "href": "/sqs",
  "steps": [
    "Create a queue named `course-orders-dlq` with default settings.",
    "Create `course-orders` with a visibility timeout of 10 seconds, `course-orders-dlq` as its dead-letter queue and **Maximum receives** 2.",
    "Open `course-orders` and send a message.",
    "Press **Poll for messages** and don't delete it. The details show it **in flight**: received, but hidden for 10 seconds.",
    "Wait 10 seconds and poll again: the same message comes back, received a second time.",
    "Wait 10 seconds and poll a third time: nothing comes back. Open `course-orders-dlq`: the message is there.",
    "On `course-orders-dlq`, press **Start DLQ redrive**: the message goes back to `course-orders`."
  ],
  "note": "This is real behaviour in the emulator: the counts are exact, and the move to the dead-letter queue happens as on AWS."
}
```

## Scaling the consumers

With EC2 consumers, an Auto Scaling group scales on queue depth, best as *backlog per instance* (messages visible ÷ instances).

With Lambda, an **event source mapping** polls the queue and calls the function with batches, scaling up to 1,250 concurrent calls unless you cap it with *maximum concurrency*.

- Set the queue's visibility timeout to at least six times the function's timeout, plus the batching window. Lambda refuses a mapping whose function timeout is longer than the visibility timeout.
- Turn on **partial batch responses** (`ReportBatchItemFailures`), so one bad message doesn't send the whole batch back.
- Give the dead-letter queue a `maxReceiveCount` of at least 5, so a throttled call isn't mistaken for a bad message.

*In the emulator, event source mappings don't deliver yet: this part is on AWS only.*

## Who may send

A queue has an access policy. Another AWS service (SNS, S3, EventBridge) can deliver if that policy allows its service principal, ideally limited with `aws:SourceArn` to the one topic, bucket or rule. EventBridge can instead use an IAM role set on the rule's target (see the EventBridge lesson).

## Encryption

New queues are encrypted at rest by default with SQS-managed keys (SSE-SQS). With SSE-KMS you choose a KMS key.

**Trap:** a service that sends to an SSE-KMS queue (SNS, S3, EventBridge) needs a *customer managed* key whose key policy lets that service use it. The AWS managed key `aws/sqs` can't be given to them.

In transit, every call uses HTTPS. A policy can refuse calls that don't (`aws:SecureTransport`).
