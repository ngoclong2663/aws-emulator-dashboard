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
| SNS → Lambda | Checks the function's permission: without `add-permission` for `sns.amazonaws.com` the delivery fails; with it, it is delivered (per the metrics). [lambda.md](lambda.md) measured that SNS starts a function |
| **Queue policy** (measured 2026-12-07) | **Enforced.** Without a statement that lets `sns.amazonaws.com` send (limited by `aws:SourceArn` to the topic), the delivery fails and the publisher gets no error |
| Encrypted queue | Needs a key policy that lets `sns.amazonaws.com` use `kms:GenerateDataKey` and `kms:Decrypt`; a disabled key blocks delivery. **Unlike AWS**, a queue encrypted with the AWS managed `alias/aws/sqs` key receives messages (AWS refuses: its policy can't be changed) |
| Missing queue | A subscription to a queue that doesn't exist is accepted; its deliveries fail |
| Subscription dead-letter queue | Receives the failed deliveries, in SNS's JSON envelope. **The emulator can't remove a `RedrivePolicy`**: `""`, `{}` and `null` are all refused; it can only be changed |
| Envelope | Without raw delivery the queue gets SNS's JSON (`Type`, `MessageId`, `TopicArn`, `Message`, …) |
| Filter policies | On attributes and on the body (`FilterPolicyScope = MessageBody`). An empty `FilterPolicy` removes the filter; `{}` is stored and matches everything. An invalid policy is refused with a message followed by a parser trace on a new line |
| FIFO topics | Need a `MessageGroupId`. With content-based deduplication, a repeat returns the same `MessageId`. A FIFO topic may subscribe a standard queue |
| Message size | Over 256 KB fails with `Message too long` |
| Email and HTTPS | Subscriptions stay `PendingConfirmation`; nothing is sent |
| CloudWatch `AWS/SNS` | `NumberOfMessagesPublished`, `NumberOfNotificationsDelivered` and `NumberOfNotificationsFailed` per `TopicName`, within a second or two |

### Known gaps
- Email, SMS and HTTP endpoints receive nothing. Not measured: delivery retry timing, `PublishBatch`, FIFO archive and replay.
- A subscription's dead-letter queue can't be removed (above).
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
- **Topics** (`/sns`, epic 19): every topic with its type, subscriptions and key.
- **Topic** (`/sns/topic?arn=`): details, the last hour's published, delivered and failed counts (CloudWatch), and one panel per subscription. For a queue or function in this account and Region, a **delivery check** reads the queue policy (or the function's policy), the queue's key and its key policy, and says whether a message can arrive; when it can't, it shows the statement or command that fixes it. It also checks the subscription's dead-letter queue. **Edit** changes raw delivery, the filter policy and its scope, and the dead-letter queue; **Unsubscribe** removes a subscription.
- **Publish message** (`/sns/publish?arn=`): subject, message, attributes (String or Number), and the group and deduplication IDs of a FIFO topic. After publishing, it watches the topic's delivered and failed counts for 12 s and lists where each copy goes.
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
2. Give every queue a policy for its topics: here as on AWS nothing arrives without it, and no error says so. The topic page shows the missing statement.
3. Encrypt subscribed queues with a customer managed key whose policy allows SNS: the emulator accepts `alias/aws/sqs`, AWS doesn't.
4. Test filter policies and FIFO topics here: they are applied. Test email, SMS and HTTP subscriptions on AWS.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon SNS developer guide](https://docs.aws.amazon.com/sns/latest/dg/), [message filtering](https://docs.aws.amazon.com/sns/latest/dg/sns-message-filtering.html), [raw message delivery](https://docs.aws.amazon.com/sns/latest/dg/sns-large-payload-raw-message-delivery.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
