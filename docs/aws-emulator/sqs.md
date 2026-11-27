# Amazon SQS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3. Lines marked **measured** come from our own probes. Fidelity numbers come from that release's `scores.json.gz`.

## 1. What SQS is, in one minute

SQS is a message queue: producers **send** messages, consumers **receive** them, process them, then **delete** them.

- A received message isn't removed. It becomes **invisible** for the queue's **visibility timeout**. If the consumer doesn't delete it in time, it reappears for another consumer, and its **receive count** goes up.
- A **dead-letter queue (DLQ)** catches messages that failed too often: the source queue's **redrive policy** says "after `maxReceiveCount` receives, move it to this DLQ".
- **Standard** queues give at-least-once delivery in roughly the order sent. **FIFO** queues (name ends in `.fifo`) keep strict order within a **message group** and drop duplicates within 5 minutes.
- Messages can be **delayed** (`DelaySeconds`) and carry typed **message attributes**.

## 2. How the SQS API works

SQS uses the **AWS JSON protocol** (`X-Amz-Target: AmazonSQS.<Operation>`). Older SDKs used a query protocol, and the emulator serves the current one. A queue is addressed by its **URL**: `https://127.0.0.1:9297/000000000000/<queue-name>` in the emulator.

| Group | Operations |
|---|---|
| Queues | `CreateQueue`, `ListQueues`, `GetQueueUrl`, `GetQueueAttributes`, `SetQueueAttributes`, `DeleteQueue`, `PurgeQueue` |
| Messages | `SendMessage`, `SendMessageBatch` (10), `ReceiveMessage` (1–10, `WaitTimeSeconds` up to 20 for long polling), `DeleteMessage`, `DeleteMessageBatch`, `ChangeMessageVisibility` |
| Dead letters | `RedrivePolicy` attribute, `ListDeadLetterSourceQueues`, `StartMessageMoveTask` (move DLQ messages back) |
| Tags | `TagQueue`, `UntagQueue`, `ListQueueTags` |

Useful attributes: `ApproximateNumberOfMessages` (available), `ApproximateNumberOfMessagesNotVisible` (in flight), `ApproximateNumberOfMessagesDelayed`, `VisibilityTimeout`, `MessageRetentionPeriod`, `DelaySeconds`, `RedrivePolicy`, `FifoQueue`, `QueueArn`.

## 3. What AWS Emulator gives you for SQS

### Coverage
- **Fidelity:** 1,437 of 1,604 SQS checks pass (**90%**). For SQS-only checks, 346 of 359 pass (**96%**). Most failures are integrations (SQS as a Lambda trigger, S3 notifications to SQS).

### Measured behaviour

| Area | Result |
|---|---|
| Create, list, delete queues (standard and FIFO), tags | Work. Queue URLs look like `https://127.0.0.1:9297/000000000000/name` |
| Message counts | **Accurate and immediate**: 5 sent → available 5; after receiving 2 → available 3, in flight 2 (unlike DynamoDB's `ItemCount`) |
| Message and system attributes | Returned (`ApproximateReceiveCount`, custom attributes) |
| Visibility timeout | `VisibilityTimeout: 0` on receive returns messages at once; expired messages come back |
| **Dead-letter redrive** | **Works**: with `maxReceiveCount: 1`, messages moved to the DLQ. `ListDeadLetterSourceQueues` finds the source |
| **`StartMessageMoveTask`** | **Works**: all 5 DLQ messages moved back to the source queue |
| Long polling | `WaitTimeSeconds: 2` on an empty queue waited 2.0 s |
| FIFO | `MessageGroupId` is required (`MissingParameter`); content-based deduplication drops a duplicate |
| Message size | **1 MiB** accepted; 1 MiB + 1 byte rejected (*"Message must be shorter than 1048576 bytes"*), matching AWS's current limit |
| `PurgeQueue` | Works, and a second purge within 60 s fails with `PurgeQueueInProgress` (403), as on AWS |
| Delay | `DelaySeconds: 5` shows up in `ApproximateNumberOfMessagesDelayed` |
| Speed | 1–20 ms per call |

### Known gaps
- **Event source mappings** (Lambda polling SQS) never deliver (see the emulator's `issues/`).
- **S3 → SQS notifications** are accepted but payloads differ from AWS.
- Everything is in memory: queues and messages disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws sqs create-queue --queue-name jobs
URL=$(aws sqs get-queue-url --queue-name jobs --query QueueUrl --output text)
aws sqs send-message --queue-url "$URL" --message-body '{"job":1}'
aws sqs receive-message --queue-url "$URL" --max-number-of-messages 10 --wait-time-seconds 5
aws sqs get-queue-attributes --queue-url "$URL" --attribute-names All
```

### JavaScript / TypeScript
```ts
import { SQSClient, SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({ region: "us-east-1", endpoint: "https://127.0.0.1:9297", credentials, requestHandler });
await sqs.send(new SendMessageCommand({ QueueUrl: url, MessageBody: JSON.stringify({ job: 1 }) }));
const { Messages } = await sqs.send(new ReceiveMessageCommand({ QueueUrl: url, WaitTimeSeconds: 5 }));
for (const m of Messages ?? []) await sqs.send(new DeleteMessageCommand({ QueueUrl: url, ReceiptHandle: m.ReceiptHandle }));
```

## 5. Practical rules

1. **Receiving is not reading.** Every receive hides the message for the visibility timeout and adds to its receive count, which can send it to the DLQ. To look at messages without consuming them, receive with `VisibilityTimeout: 0`, and know it still counts as a receive.
2. Use `WaitTimeSeconds` (long polling) in consumers instead of tight loops.
3. FIFO: always send a `MessageGroupId`; turn on content-based deduplication or send a `MessageDeduplicationId`.
4. Don't purge twice within 60 seconds.
5. Test Lambda triggers on SQS on real AWS: event source mappings don't deliver in the emulator.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator) (fidelity scores, `issues/`)
- [Amazon SQS developer guide](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/)
- Our probe script (JS SDK v3, emulator 1.0.635), 2026-11-27
