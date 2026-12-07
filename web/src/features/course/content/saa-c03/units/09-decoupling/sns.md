A **topic** pushes each published message to every subscriber at once. Subscribers can be SQS queues, Lambda functions, HTTP/S endpoints, email, SMS, mobile push and Firehose streams.

## Why fan-out

A standard topic doesn't hold messages for anyone to pull later: it pushes, retries by its delivery policy (for SQS and Lambda subscribers, for days), and can send what still fails to the **subscription's** dead-letter queue.

That's why the classic pattern is **fan-out**: SNS topic → one SQS queue per consumer. Each consumer gets its own durable copy and its own pace, and a new consumer is a new subscription, with no change to the publisher.

## Details the exam asks about

- **Filter policies** on a subscription let it receive only matching messages (by message attributes or by body), so one topic serves many consumers without each one throwing most messages away.
- **FIFO topics** keep order and drop duplicates. Only SQS queues subscribe to them, FIFO or standard (a standard queue loses the order and deduplication). A FIFO topic can also **archive** messages for up to 365 days and replay them to a subscriber.
- **The queue's access policy** must allow `sns.amazonaws.com` to send, limited to the topic's ARN (and an SSE-KMS queue needs a customer managed key, as in the SQS lesson).

```tryit
{
  "title": "A fan-out where one queue is refused",
  "href": "/sns/topic?arn=arn:aws:sns:us-east-1:000000000000:course-order-events",
  "steps": [
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a topic and two queues, and subscribe both queues to the topic:",
      "code": "aws sns create-topic --name course-order-events\naws sqs create-queue --queue-name course-billing\naws sqs create-queue --queue-name course-shipping\nfor q in course-billing course-shipping; do\n  aws sns subscribe --topic-arn arn:aws:sns:us-east-1:000000000000:course-order-events \\\n    --protocol sqs --notification-endpoint arn:aws:sqs:us-east-1:000000000000:$q\ndone"
    },
    "Open the topic `course-order-events`. Each subscription says whether a message can reach its queue: both say **Refused by the queue's policy**, because neither queue lets the topic send, and the page shows the statement each one needs.",
    {
      "text": "Add that statement to `course-billing` only:",
      "code": "aws sqs set-queue-attributes \\\n  --queue-url \"$(aws sqs get-queue-url --queue-name course-billing --query QueueUrl --output text)\" \\\n  --attributes '{\"Policy\":\"{\\\"Version\\\":\\\"2012-10-17\\\",\\\"Statement\\\":[{\\\"Effect\\\":\\\"Allow\\\",\\\"Principal\\\":{\\\"Service\\\":\\\"sns.amazonaws.com\\\"},\\\"Action\\\":\\\"sqs:SendMessage\\\",\\\"Resource\\\":\\\"arn:aws:sqs:us-east-1:000000000000:course-billing\\\",\\\"Condition\\\":{\\\"ArnEquals\\\":{\\\"aws:SourceArn\\\":\\\"arn:aws:sns:us-east-1:000000000000:course-order-events\\\"}}}]}\"}'"
    },
    "Refresh the topic: `course-billing` says **Can deliver**, `course-shipping` is still refused. Press **Publish message** and publish `{\"order\": 1001}`. Within a few seconds the page counts one delivery made and one failed. SNS told the publisher nothing about the failure.",
    "Open `course-billing` in SQS and poll: the message is there, wrapped in SNS's JSON envelope. `course-shipping` is empty.",
    "Back on the topic, edit the `course-billing` subscription: turn on **Raw message delivery** and set the filter policy `{\"kind\": [\"order\"]}`. Publish the same message again: nothing new reaches `course-billing`, because the message has no `kind` attribute.",
    "Publish once more with the message attribute `kind` = `order` (String). Poll `course-billing`: this one arrives, exactly as published, without the envelope."
  ],
  "note": "The emulator checks the queue policy, and the key policy of an encrypted queue, as AWS does. Unlike AWS, it also delivers to a queue encrypted with the AWS managed key `aws/sqs`, which AWS refuses: on AWS, encrypt a subscribed queue with a customer managed key."
}
```

## Fan-out and S3

An S3 event notification goes to one destination per event type and prefix. To send the same "object created" event to several consumers, notify an SNS topic (or EventBridge) and fan out from there.
