# Amazon SNS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What SNS is, in one minute
SNS is publish and subscribe: a producer **publishes** a message to a **topic**, and SNS delivers a copy to every **subscription**.

- Subscribers can be SQS queues, Lambda functions, HTTP endpoints, email and SMS. "Fan-out" is one topic delivering to several queues, so each consumer gets its own copy.
- With **raw message delivery**, a queue receives the message body as it was published. Without it, the body is SNS's JSON envelope around the message.
- A **filter policy** on a subscription lets through only the messages it matches, by message attributes (or by the body, with a filter policy scope).
- A queue must allow the topic to send to it: a **queue policy** for `sns.amazonaws.com` with the topic's ARN as `aws:SourceArn`. A function needs a Lambda permission.
- **FIFO topics** (name ends in `.fifo`) keep order within a message group and deliver to FIFO queues.

```text
publisher ─→ topic ─→ subscription (raw, filter kind=order) ─→ queue A
                   └→ subscription ─→ function
```

## 2. How the API works
Query protocol with XML responses, under the service name `sns`. Topics and subscriptions are addressed by **ARN**: `arn:aws:sns:us-east-1:000000000000:<topic>` in the emulator.

| Group | Operations |
|---|---|
| Topics | `CreateTopic`, `ListTopics`, `GetTopicAttributes`, `SetTopicAttributes`, `DeleteTopic` |
| Subscriptions | `Subscribe`, `ConfirmSubscription`, `ListSubscriptionsByTopic`, `GetSubscriptionAttributes`, `SetSubscriptionAttributes` (`RawMessageDelivery`, `FilterPolicy`, `FilterPolicyScope`, `RedrivePolicy`), `Unsubscribe` |
| Publishing | `Publish`, `PublishBatch` (10) |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

## 3. What AWS Emulator gives you

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_sns_topic`, `aws_sns_topic_subscription` (`protocol = "sqs"`, `raw_message_delivery = true`) and the queue's `aws_sqs_queue_policy` apply, re-plan with **no changes**, and destroy |
| SQS subscription | Delivers right after it is made: no confirmation step |
| **SNS → SQS, raw** | **Works.** A message published with the attribute `kind = order` arrived within about 2 s, with the body as published and `kind` as an SQS message attribute |
| **Filter policy** | **Works.** With `{"kind":["order"]}` on the subscription, a message with `kind = other` wasn't delivered, and one with `kind = order` was |
| Tagging API | Finds the topic |
| SNS → Lambda | Not measured in this round. [lambda.md](lambda.md) measured that SNS starts a function |

### Known gaps
- Not measured: FIFO topics, delivery without raw message delivery (the JSON envelope), filter policies on the body, email, SMS and HTTP subscriptions, delivery retries and a subscription's dead-letter queue, `PublishBatch`.
- Not measured: whether a delivery fails without the queue policy. (EventBridge does check its permissions: [eventbridge.md](eventbridge.md).)
- Everything is in memory: topics and subscriptions disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
TOPIC=arn:aws:sns:us-east-1:000000000000:orders
aws sns publish --topic-arn $TOPIC --message hello \
  --message-attributes '{"kind":{"DataType":"String","StringValue":"order"}}'
SUB=$(aws sns list-subscriptions-by-topic --topic-arn $TOPIC --query 'Subscriptions[0].SubscriptionArn' --output text)
aws sns set-subscription-attributes --subscription-arn $SUB --attribute-name FilterPolicy --attribute-value '{"kind":["order"]}'
aws sqs receive-message --queue-url https://127.0.0.1:9297/000000000000/orders-q \
  --wait-time-seconds 5 --message-attribute-names All
```

### Terraform (what we applied)
```hcl
resource "aws_sns_topic" "t" { name = "orders" }
resource "aws_sqs_queue" "q" { name = "orders-q" }

resource "aws_sqs_queue_policy" "q" {
  queue_url = aws_sqs_queue.q.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "sns.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.q.arn
      Condition = { ArnEquals = { "aws:SourceArn" = aws_sns_topic.t.arn } }
    }]
  })
}

resource "aws_sns_topic_subscription" "s" {
  topic_arn            = aws_sns_topic.t.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.q.arn
  raw_message_delivery = true
}
```
Add `sns = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
- **Architecture designer:** the **SNS topic** kind (`topic`), with one option: FIFO. A FIFO topic is named `<name>.fifo`, with content-based deduplication.
  - **Connections:** a topic **subscribes** queues (a subscription with raw message delivery, and a queue policy that lets this topic send) and functions (a subscription and a Lambda permission for `sns.amazonaws.com`). Instances, groups and functions **publish** to a topic (an IAM statement for `sns:Publish` on it).
  - **Checks:** a FIFO topic connects to FIFO queues only, a FIFO queue only to a FIFO topic, and designs subscribe functions to standard topics only.
  - A parameter can hold a topic's ARN.
- **Resources by tag:** topics come from the tagging API.
- **Diagram:** a **subscribes** line from the topic to each queue or function, from `ListSubscriptionsByTopic`.
- **Open as a design:** the topic's fact is FIFO or not (`GetTopicAttributes`, `FifoTopic`), and its name loses `.fifo`. Subscriptions become connections. A role statement that allows `sns:Publish` on the topic becomes a **publishes** connection, and a parameter whose value is the topic's ARN refers to it.
- **Cost tab:** per use: publishes (the first million a month are free). Deliveries to SQS queues and Lambda functions cost nothing more. A **FIFO topic is not priced** yet (it is paid per publish and per GB of payload).

## 6. Practical rules
1. Use raw message delivery for queues unless the consumer wants SNS's envelope.
2. Give every queue a policy for its topics: on AWS nothing arrives without it, and no error says so.
3. Test filter policies here: they are applied.
4. Test FIFO topics and other subscription types on AWS until they are measured.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon SNS developer guide](https://docs.aws.amazon.com/sns/latest/dg/), [message filtering](https://docs.aws.amazon.com/sns/latest/dg/sns-message-filtering.html), [raw message delivery](https://docs.aws.amazon.com/sns/latest/dg/sns-large-payload-raw-message-delivery.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
