# Epic 19: SNS, Kinesis and KMS pages

| | |
|---|---|
| **Status** | Built (2026-12-07): M0 to M4 in both APIs, at parity |
| **Goal** | A developer or learner who made topics, streams and keys (with Terraform, a design, or the course) can see them, publish a message and find out why it didn't arrive, put and replay records, and encrypt, disable or rotate a key and see what that breaks |
| **Depends on** | Epic 5 (SQS: the subscriptions' queues), Epic 12 (navigation), Epic 13 (the queue policy check), Epic 18 M4 and M5 (the designer kinds and the course lessons that point here) |
| **Background** | [sns.md](../../docs/aws-emulator/sns.md), [kinesis.md](../../docs/aws-emulator/kinesis.md), [kms.md](../../docs/aws-emulator/kms.md) |

## Why
Epic 18 put SNS, Kinesis and KMS in the designer and the course, but the console has no page for them. A lesson's **Try it** can only say "run this command". All three really work in the emulator (measured below), so a page can show what happens, not only what is configured.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: Epic 18 M5's known limits** | **Yes, first** | One failing key read no longer fails Resources by tag; a queue or table encryption read error no longer fails the diagram; an on-demand stream's fact no longer shows the emulator's 4 shards |
| **M1: See** | **Yes** | Topics with their subscriptions, streams with their shards, keys (customer and AWS managed) with aliases, policy, rotation and deletion date. Tiles, navigation, search, home counts |
| **M2: Act and explain** | **Yes** | Publish to a topic and see, per subscription, whether delivery can work and why not. Put records and read them back from any position (replay). Encrypt, decrypt and make data keys; what uses a key |
| **M3: Change state** | **Yes, small** | Disable and enable a key, rotation on or off and rotate now, schedule and cancel deletion. A subscription's raw delivery, filter policy and dead-letter queue; unsubscribe. A provisioned stream's shard count and retention |
| **M4: The course** | **Yes** | Try it steps in units 8, 9 and 12 that use these pages |
| Create and delete topics, streams and keys | **No** | Terraform, designs and the CLI do it; the lessons use them |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-07)
| Fact | Design impact |
|---|---|
| **SNS checks the queue policy.** A queue without a statement for the topic gets nothing; `NumberOfNotificationsFailed` counts it | M2: each SQS subscription shows "allowed", "refused" or "can't tell", with the statement to add (EventBridge's check, with `sns.amazonaws.com` as the principal) |
| **SNS checks the queue's key.** A queue encrypted with a key whose policy doesn't let `sns.amazonaws.com` use it gets nothing, even with the key enabled; with the statement it arrives; a disabled key blocks it again | M2: the subscription shows the key's state and whether its policy lets SNS use it, with the statement to add |
| A subscription to a queue that doesn't exist is accepted, and its deliveries fail | M2: marked "queue doesn't exist" |
| A subscription's dead-letter queue (`RedrivePolicy`) receives what failed, in SNS's envelope | M1 shows it; M2 says failed messages go there; M3 sets it |
| **The emulator can't remove a `RedrivePolicy`**: `""`, `{}` and `null` are all refused. An empty `FilterPolicy` removes a filter; `{}` is stored and matches everything | M3 changes a dead-letter queue but can't remove one, and says so; `{}` shows as no filter |
| Unlike AWS, a queue encrypted with the AWS managed `alias/aws/sqs` key receives SNS's messages | M2 marks it "aws-managed": works here, refused on AWS |
| SNS → Lambda checks the function's policy: without a permission for `sns.amazonaws.com` the delivery fails | M2 checks functions as well as queues |
| Filter policies on attributes and on the body (`FilterPolicyScope`) are applied; an invalid one is refused with a message | M2 can't say whether a message matched (SNS has no test call): a subscription with a filter policy says it may drop the message. M3 shows the emulator's message |
| Raw delivery off: the queue gets SNS's JSON envelope (Type, MessageId, TopicArn, Subject, Message, MessageAttributes) | The publish form says which subscriptions get the envelope |
| FIFO topics need a message group ID; content-based deduplication drops a repeat (the same message ID comes back); a FIFO topic may subscribe a standard queue | The publish form asks for a group (and a deduplication ID without content-based deduplication) |
| `NumberOfMessagesPublished`, `NumberOfNotificationsDelivered`, `NumberOfNotificationsFailed` per topic (not per subscription) | M2: the last hour's counts on the topic. "No record" when there are none (the emulator's metric store fills, epic 13) |
| Email and HTTP subscriptions stay "PendingConfirmation" (no ARN) | Shown as pending; nothing to check |
| A message over 256 KB is refused ("Message too long"); an unknown topic: `NotFound` | Errors shown as the API's |
| Kinesis: `PutRecord` returns the shard and sequence number; `ExplicitHashKey` picks the shard; `PutRecords` answers per record | M2: put shows where the record went |
| Kinesis: `TRIM_HORIZON`, `LATEST`, `AT_SEQUENCE_NUMBER`, `AFTER_SEQUENCE_NUMBER` and `AT_TIMESTAMP` all read as on AWS; `MillisBehindLatest` is reported; an unknown sequence number is refused | M2: read from any position |
| After an empty `LATEST` read, the returned `NextShardIterator` gets records put later; a new `LATEST` iterator skips them | "Read more" goes on from the iterator the read returned (iterators last 5 minutes) |
| After `UpdateShardCount` the stream is `UPDATING` for a few seconds and refuses a retention change; scaling is at most 2x per call | M3 applies retention first, then shards; a busy stream is `STREAM_BUSY` (409) |
| A resharded stream keeps its closed shards (with an ending sequence number); a closed shard's last read gives no next iterator and lists its child shards | M1 shows open and closed shards and their parents; M2 says a closed shard has ended and names its children |
| Records up to 1 MiB; retention 24 to 8,760 hours (less is refused); `UpdateShardCount` with uniform scaling works within seconds | M3 limits; the emulator's messages shown |
| An encrypted stream with a disabled key refuses `GetRecords` (`KMSDisabledException`) | M2 shows it as such |
| Enhanced fan-out consumers can be registered and listed | M1 lists them (read only) |
| KMS: `ListKeys` returns customer and AWS managed keys; an AWS managed key appears once a service uses it (`alias/aws/sns`) | M1: two tabs, as on AWS |
| KMS: encryption context must match on decrypt (`InvalidCiphertextException` otherwise); plain text at most 4,096 bytes | M2: the context is part of the form, and the error says why |
| KMS: a disabled key refuses encrypt and decrypt (`DisabledException`); a key pending deletion refuses them (`KMSInvalidStateException`); cancelling a deletion leaves the key **disabled** | M3 says so before and after |
| KMS: rotation with a period (90 to 2,560 days), `RotateKeyOnDemand`, `ListKeyRotations`; old ciphertext still decrypts after rotation | M3: rotate now, then decrypt what was encrypted before |
| `RotateKeyOnDemand` is asynchronous: the rotation is listed about a second later; `ListKeyRotations` gives `KeyMaterialState` (`CURRENT`, `NON_CURRENT`) | The key page reads again 2 s after "Rotate now"; the history shows each rotation's state |
| KMS: disable, enable, schedule deletion refuse an alias (key ID or ARN only) | Both APIs resolve the key first |
| KMS: asymmetric (RSA, ECC), HMAC and multi-Region keys exist, sign and verify | M1 shows spec, usage and multi-Region; crypto in M2 is for symmetric keys only |

## Scope
**In**
- **M1:** SNS topics (FIFO, display name, encryption key, subscription counts) and one topic (subscriptions with protocol, endpoint, raw delivery, filter policy, dead-letter queue; access policy; tags). Kinesis streams (mode, status, open shards, retention, encryption, consumers) and one stream (shards open and closed with parents and hash ranges, consumers, Lambda mappings, tags). KMS keys in two tabs (customer managed, AWS managed) and one key (aliases, state, spec, usage, origin, multi-Region, rotation and its history, deletion date, key policy, grants, tags). Tiles, side navigation, search entries, home counts. Queues, keys and functions link to their pages.
- **M2:** Publish (message, subject, attributes, FIFO group and deduplication) and, per subscription, the delivery check; the topic's counts for the last hour. Put a record (partition key, optional explicit hash key) and read records (shard, position, limit; data as text when it is UTF-8). Encrypt, decrypt (with encryption context), generate a data key. "Used by" on a key: buckets, queues, tables, secrets, databases, file systems, streams and topics that report it.
- **M3:** Key: disable, enable, rotation on or off with its period, rotate now, schedule deletion (7 to 30 days) and cancel it; customer managed keys only. Subscription: raw delivery, filter policy and its scope, dead-letter queue, unsubscribe. Stream: shard count (provisioned) and retention.
- **M4:** Try it steps in unit 9 (fan-out with a refused queue; replaying a stream), unit 12 (encrypt with context, disable a key and see a secret refuse, rotation, deletion) and unit 8 (SSE-KMS and the key's "used by").

**Out:** creating or deleting topics, streams and keys; SMS, email, mobile push and HTTP endpoints (shown, not checked); sign and verify; grants (listed only); key policy editing; Firehose; enhanced fan-out reading.

## User stories
- **SNS-1:** List topics with their subscriptions, and open one.
- **SNS-2:** Publish a message, and see for each subscription whether it can be delivered, and what to add when not.
- **SNS-3 (M3):** Change a subscription's raw delivery, filter policy or dead-letter queue, or remove it.
- **KIN-1:** List streams and open one: its shards (open and closed), consumers and Lambda mappings.
- **KIN-2:** Put a record and see which shard took it; read a shard from the start, the end, a sequence number or a time.
- **KIN-3 (M3):** Change a provisioned stream's shard count or retention.
- **KMS-1:** List customer and AWS managed keys and open one: aliases, state, policy, rotation, deletion date.
- **KMS-2:** Encrypt and decrypt text, with an encryption context; make a data key; see what uses the key.
- **KMS-3 (M3):** Disable or enable a key, turn rotation on or off, rotate now, schedule or cancel its deletion, and see what that breaks.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/sns/topics` | `ListTopics`, `GetTopicAttributes` |
| GET | `/sns/topics/detail?arn=` | `GetTopicAttributes`, `ListSubscriptionsByTopic`, `GetSubscriptionAttributes`, `ListTagsForResource`; M2: `GetQueueAttributes`, `DescribeKey`, `GetKeyPolicy`, `GetMetricStatistics` |
| POST | `/sns/publish` (`{ topicArn, message, subject?, attributes?, groupId?, deduplicationId? }`) | `Publish` |
| PUT | `/sns/subscriptions` (`{ arn, raw?, filterPolicy?, filterPolicyScope?, deadLetterQueueArn? }`) (M3) | `SetSubscriptionAttributes` |
| DELETE | `/sns/subscriptions?arn=` (M3) | `Unsubscribe` |
| GET | `/kinesis/streams` | `ListStreams`, `DescribeStreamSummary` |
| GET | `/kinesis/streams/detail?name=` | `DescribeStreamSummary`, `ListShards`, `ListStreamConsumers`, `ListEventSourceMappings`, `ListTagsForStream` |
| POST | `/kinesis/put` (`{ stream, partitionKey, data, explicitHashKey? }`) | `PutRecord` |
| POST | `/kinesis/read` (`{ stream, shard, position, sequenceNumber?, timestamp?, limit, iterator? }` → `{ records, caughtUp, ended, childShards, nextIterator }`) | `GetShardIterator` (skipped when `iterator`, an earlier read's `nextIterator`, is sent), `GetRecords` (until records come or the shard is caught up, at most 5 calls) |
| PUT | `/kinesis/streams` (`{ name, shards?, retentionHours? }`) (M3) | `UpdateShardCount`, `Increase`/`DecreaseStreamRetentionPeriod` |
| GET | `/kms/keys` | `ListKeys`, `DescribeKey`, `ListAliases`, `GetKeyRotationStatus` |
| GET | `/kms/keys/detail?id=` | `DescribeKey`, `ListAliases`, `GetKeyPolicy`, `GetKeyRotationStatus`, `ListKeyRotations`, `ListGrants`, `ListResourceTags` |
| GET | `/kms/keys/used-by?id=` (M2) | S3 `GetBucketEncryption`, SQS, DynamoDB, Secrets Manager, RDS, EFS, Kinesis, SNS reads |
| POST | `/kms/encrypt`, `/kms/decrypt`, `/kms/data-key` (M2) | `Encrypt`, `Decrypt`, `GenerateDataKey` |
| POST | `/kms/keys/state` (`{ id, enabled }`), `/kms/keys/rotation` (`{ id, enabled, periodDays? }`), `/kms/keys/rotate` (`{ id }`), `/kms/keys/deletion` (`{ id, days }`); DELETE `/kms/keys/deletion?id=` (M3) | `EnableKey`, `DisableKey`, `EnableKeyRotation`, `DisableKeyRotation`, `RotateKeyOnDemand`, `ScheduleKeyDeletion`, `CancelKeyDeletion` |

Names and ARNs travel as query parameters. Text is UTF-8; binary data travels as base64, and a record or plain text that isn't UTF-8 has `text: null`. A read returns `caughtUp` (whether `MillisBehindLatest` was 0), not the milliseconds, so both APIs answer the same.

New error codes: `TOPIC_NOT_FOUND`, `SUBSCRIPTION_NOT_FOUND`, `STREAM_NOT_FOUND`, `SHARD_NOT_FOUND`, `KEY_NOT_FOUND` (404); `INVALID_MESSAGE`, `INVALID_RECORD`, `INVALID_POSITION`, `INVALID_CIPHERTEXT`, `KEY_DISABLED`, `KEY_PENDING_DELETION`, `AWS_MANAGED_KEY` (400); `STREAM_BUSY`, `KEY_INVALID_STATE` (409). Other refusals keep `AWS_VALIDATION_ERROR` (400), such as setting the shards of an on-demand stream (with `details.fields.shards`). An expired iterator is `INVALID_POSITION`.

## Build plan
1. M0 in both APIs, with parity steps.
2. M1 and M2, service by service (SNS, Kinesis, KMS): Next.js server and routes, pages, then the Rust API, parity steps for each.
3. M3, then M4's Try it steps, each run on a fresh emulator with the lesson's own steps.
4. Prove the delivery check by breaking it: no queue policy, a policy for another topic, a missing queue, a disabled key, a key policy without SNS: each gives a different, right answer in both APIs.
5. Browser tests, design checks, docs (`sns.md`, `kinesis.md`, `kms.md` §5), navigation (epic 12's steps).

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: Known limits | – | The three limits of epic 18 M5 are gone in both APIs |
| M1: See | SNS-1, KIN-1, KMS-1 | Topics, streams and keys made by Terraform or a design show with their parts |
| M2: Act and explain | SNS-2, KIN-2, KMS-2 | A message that doesn't reach a queue can be explained from the console; records can be replayed; text round-trips through a key |
| M3: Change state | SNS-3, KIN-3, KMS-3 | Disabling a key makes its queue refuse and the console says why; enabling it fixes it |
| M4: The course | – | Units 8, 9 and 12 have Try it steps on these pages, run on a fresh emulator |

## Built (2026-12-07)
- **M0:** Resources by tag keeps a key whose `DescribeKey` fails for any reason but not-found; the diagram's encryption reads tolerate a failing service; an on-demand stream's fact has 0 shards (the design and cost tab no longer count the emulator's 4).
- **M1–M3:** `/sns` (topics, topic, publish), `/kinesis` (streams, stream with put and read), `/kms` (customer and AWS managed keys, key with crypto, used by, rotation, state and deletion). New "Analytics" category in the service list; home counts for topics, data streams and customer managed keys; links from EventBridge targets and Resources by tag.
- **Delivery check:** shares EventBridge's policy evaluation (`server/events/access.ts`, now with a service principal) for queue policies, key policies and function policies.
- **M4:** Try it steps in `09-decoupling/sns.md`, `09-decoupling/streams.md`, `12-security/kms.md` and `08-object-storage/access-encryption.md`, each run on the emulator with the lesson's own commands and steps.
- **Tests:** browser tests of every page and action at 1440 and 390 px (no sideways scroll); taste-skill and impeccable with only the expected warnings; `make parity` at 0 mismatches.

