An **event bus** receives events and **rules** route them. Each rule has an **event pattern** (match on any field: `source`, `detail-type`, values in `detail`, prefixes, numbers, `anything-but`…) and up to 5 **targets**: queues, functions, topics, Step Functions, other buses, API destinations (any HTTPS endpoint).

| Bus | Events from |
|---|---|
| Default | AWS services (an EC2 state change, an S3 object created when turned on, API calls recorded by CloudTrail) |
| Custom | Your applications (`PutEvents`) |
| Partner | SaaS providers |

## Features the exam asks about

- **Schedules:** EventBridge Scheduler runs a target on a `cron`, a `rate` or once at a time. It's the managed answer to "run this every night" without a server.
- **Archive and replay:** keep events and send them again to the bus, for example after fixing a bug in a consumer.
- **Input transformer:** reshape the event before the target sees it.
- **Cross-account:** a bus's resource policy lets other accounts put events on it.
- **Schema registry:** EventBridge can discover the shape of events on a bus and generate code bindings for them.
- **Pipes:** a point-to-point integration with no code: one source (SQS, Kinesis, DynamoDB Streams, MSK…) → optional filter → optional enrichment (a function, an API) → one target. Use it where you'd otherwise write a function only to move data from a queue or stream to a target.

## Permission to deliver

For a queue, topic or function, EventBridge uses either an **IAM role set on the rule's target**, or the target's **resource-based policy** (a queue policy for `events.amazonaws.com`, a function permission) when no role is set.

Without either, the rule matches and nothing arrives. The sender gets no error: only the rule's `FailedInvocations` metric shows it, and a dead-letter queue on the target keeps the events.

```tryit
{
  "title": "A rule that matches, and a delivery that fails",
  "href": "/eventbridge/send?bus=course-shop",
  "steps": [
    "Do the SQS lesson's Try it first, so that the queue `course-orders` exists.",
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a bus, a rule for new orders, and a target that sends them to `course-orders`:",
      "code": "aws events create-event-bus --name course-shop\naws events put-rule --name new-orders --event-bus-name course-shop \\\n  --event-pattern '{\"source\":[\"course.shop\"],\"detail-type\":[\"OrderPlaced\"]}'\naws events put-targets --rule new-orders --event-bus-name course-shop \\\n  --targets Id=orders,Arn=arn:aws:sqs:us-east-1:000000000000:course-orders"
    },
    "Open **Send event** on the `course-shop` bus. Send an event with the source `course.shop` and the detail type `OrderPlaced`. The page shows that `new-orders` matched, and then that a delivery failed.",
    "Open the rule `new-orders`. It says why: `course-orders` has no queue policy that lets `events.amazonaws.com` send to it, and shows the statement it needs.",
    {
      "text": "Add that statement to the queue's policy:",
      "code": "aws sqs set-queue-attributes \\\n  --queue-url \"$(aws sqs get-queue-url --queue-name course-orders --query QueueUrl --output text)\" \\\n  --attributes '{\"Policy\":\"{\\\"Version\\\":\\\"2012-10-17\\\",\\\"Statement\\\":[{\\\"Effect\\\":\\\"Allow\\\",\\\"Principal\\\":{\\\"Service\\\":\\\"events.amazonaws.com\\\"},\\\"Action\\\":\\\"sqs:SendMessage\\\",\\\"Resource\\\":\\\"arn:aws:sqs:us-east-1:000000000000:course-orders\\\",\\\"Condition\\\":{\\\"ArnEquals\\\":{\\\"aws:SourceArn\\\":\\\"arn:aws:events:us-east-1:000000000000:rule/course-shop/new-orders\\\"}}}]}\"}'"
    },
    "Send the event again, then open `course-orders` and poll: the order has arrived."
  ],
  "note": "The emulator checks these permissions as AWS does, so this failure is the real one. A role on the target is the other fix; this exercise uses the policy."
}
```

## A newer bus (2026)

In September 2026 AWS added an enhanced custom event bus, with *subscribers* in place of rules, strict ordering and built-in retention. The bus described here is now called *Custom event bus – classic*. The exam guide predates the new one, so this unit teaches rules and targets.

## EventBridge or SNS?

**EventBridge** when routing depends on the content of the event, when the events come from AWS services or SaaS, or when you want schedules, archive and replay.

**SNS** when one message must reach many subscribers fast, including email, SMS or mobile push.
