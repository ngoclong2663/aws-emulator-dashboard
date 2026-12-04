A **topic** pushes each published message to every subscriber at once. Subscribers can be SQS queues, Lambda functions, HTTP/S endpoints, email, SMS, mobile push and Firehose streams.

## Why fan-out

A standard topic doesn't hold messages for anyone to pull later: it pushes, retries by its delivery policy (for SQS and Lambda subscribers, for days), and can send what still fails to the **subscription's** dead-letter queue.

That's why the classic pattern is **fan-out**: SNS topic → one SQS queue per consumer. Each consumer gets its own durable copy and its own pace, and a new consumer is a new subscription, with no change to the publisher.

## Details the exam asks about

- **Filter policies** on a subscription let it receive only matching messages (by message attributes or by body), so one topic serves many consumers without each one throwing most messages away.
- **FIFO topics** keep order and drop duplicates. Only SQS queues subscribe to them, FIFO or standard (a standard queue loses the order and deduplication). A FIFO topic can also **archive** messages for up to 365 days and replay them to a subscriber.
- **The queue's access policy** must allow `sns.amazonaws.com` to send, limited to the topic's ARN (and an SSE-KMS queue needs a customer managed key, as in the SQS lesson).

## Fan-out and S3

An S3 event notification goes to one destination per event type and prefix. To send the same "object created" event to several consumers, notify an SNS topic (or EventBridge) and fan out from there.
