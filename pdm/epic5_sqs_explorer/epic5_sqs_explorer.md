# Epic 5: SQS Explorer

| | |
|---|---|
| **Status** | Built (M1–M3) in both APIs and the UI |
| **Goal** | A developer can see the queues their app uses in the emulator, send test messages, inspect what's waiting or stuck in a dead-letter queue, and move failed messages back, from a browser |
| **Depends on** | Epic 1 foundation (shell, `/api/v1`), Epic 4 (the Rust API must stay at parity) |
| **Background** | [docs/aws-emulator/sqs.md](../../docs/aws-emulator/sqs.md) |

## Why SQS next

| Candidate | Fidelity (own checks) | Value in a local console |
|---|---|---|
| **SQS** | **96%** (346/359) | High: queues sit between most services. Seeing what's queued, stuck or dead-lettered is a daily debugging need |
| Secrets Manager | 100% (235/236) | Medium: list, view and edit secrets. Small, could be paired with SSM Parameter Store |
| SNS | 97% (286/296) | Medium: topics and subscriptions; most value comes with SQS subscriptions |
| Lambda | 77% (621/810) | High, but Python/Node ZIP only and triggers don't deliver: better after SQS |

## Emulator facts this epic relies on (measured)

| Fact | Design impact |
|---|---|
| Queue counts (available, in flight, delayed) are accurate and immediate | Show them in the list and the queue page, refreshing every 5 s |
| **Receiving hides messages and increments their receive count**, which can move them to a DLQ | "Poll for messages" is an explicit action with a warning, like the AWS console. Options: visibility timeout (default 30 s, 0 = return at once), max 10, wait 0–20 s |
| DLQ redrive and `StartMessageMoveTask` work | DLQ page: "Start DLQ redrive" moves messages back to their source queue |
| Messages up to 1 MiB | Send form checks the size in bytes before sending |
| FIFO requires `MessageGroupId`; content-based dedup works | Send form shows group and dedup ID fields for `.fifo` queues |
| Purge is limited to once per 60 s (`PurgeQueueInProgress`) | Map to a clear `409 PURGE_IN_PROGRESS`; disable Purge for 60 s after a purge |
| Queue URL is `https://127.0.0.1:9297/000000000000/<name>` | The API addresses queues **by name** (`/sqs/queues/:name`) and resolves the URL server-side |

## Scope

**In scope**
- Queues: list (type, available, in flight, delayed, DLQ link), create (standard/FIFO, visibility timeout, retention, delay, optional DLQ with max receives), delete, purge.
- Queue details: attributes, ARN, URL, redrive policy, tags, and for a DLQ its source queues.
- **Send message**: body (text or JSON), message attributes, delay, and for FIFO a group ID and dedup ID.
- **Poll for messages**: receive up to 10 with a chosen visibility timeout and wait time. Show body (pretty JSON), attributes, receive count and sent time. Delete selected messages, or let them return.
- **DLQ redrive**: move messages from a DLQ back to its source queue (`StartMessageMoveTask`), with the task status.

**Out of scope (for now)**
- Lambda triggers (event source mappings don't deliver in the emulator).
- Editing queue attributes after creation (except the redrive policy, if time allows).
- SNS subscriptions to queues (a separate SNS epic).

## User stories
- **SQS-1:** List queues with type and live counts; select a queue, then Purge, Delete or Create queue.
- **SQS-2:** Create a queue (standard or FIFO), with defaults that match AWS and an optional dead-letter queue.
- **SQS-3:** Queue page: details (URL and ARN with copy, attributes in human units), redrive policy, tags.
- **SQS-4:** Send a message from a form, with size validation and FIFO fields.
- **SQS-5:** Poll for messages, with the warning about visibility and receive counts; view and delete messages.
- **SQS-6:** For a DLQ, see its source queues and start a redrive back to them.
- **SQS-7:** Purge with confirmation; Purge disabled for 60 s afterwards.

## API contract (both Next.js and Rust)

| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/sqs/queues` | `ListQueues` + `GetQueueAttributes`, `CreateQueue` (+ `GetQueueAttributes` of the DLQ for its ARN) |
| GET / DELETE | `/sqs/queues/:name` | `GetQueueUrl`, `GetQueueAttributes`, `ListQueueTags`, `ListDeadLetterSourceQueues`; `DeleteQueue` |
| POST | `/sqs/queues/:name/purge` | `PurgeQueue` |
| POST | `/sqs/queues/:name/messages` | `SendMessage` |
| POST | `/sqs/queues/:name/messages/receive` | `ReceiveMessage` (body: `max`, `visibilityTimeout`, `waitSeconds`) |
| DELETE | `/sqs/queues/:name/messages` | `DeleteMessageBatch` (body: receipt handles, 10 per call) |
| POST | `/sqs/queues/:name/redrive` | `StartMessageMoveTask` (this queue is the DLQ) |
| GET | `/sqs/queues/:name/redrive` | `ListMessageMoveTasks` (status of the latest task) |

New error codes: `QUEUE_NOT_FOUND` (404), `QUEUE_ALREADY_EXISTS` (409), `PURGE_IN_PROGRESS` (409), `MESSAGE_TOO_LARGE` (400).

## Build plan
1. **Next.js API:** `web/src/server/sqs/`, `web/src/app/api/v1/sqs/**`, error codes in `api-error.ts`.
2. **Rust API:** `backend/crates/sqs/` (domain · ports · application · adapters · http), the same error codes in `shared::aws::failure`, and the router.
3. **Parity:** extend the parity scenario with SQS steps (create, send, receive, delete, purge, DLQ redrive, errors). Both APIs must match before the UI is done.
4. **UI:** `web/src/features/sqs/` and `app/(console)/sqs/**` in the Cloudscape style: queue list, queue page with **Details | Send and receive | Dead-letter** sections, side nav "Amazon SQS → Queues".
5. **Checks:** typecheck, lint, `make backend-check`, `make backend-test`, the parity scenario, taste-skill inspect and impeccable on the new pages.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: Queues | SQS-1, SQS-2, SQS-3, SQS-7 | Queues can be listed, created, inspected, purged and deleted through both APIs |
| M2: Messages | SQS-4, SQS-5 | A send → poll → delete round trip works in the UI against both APIs |
| M3: Dead letters | SQS-6 | A message that fails `maxReceiveCount` times can be found in the DLQ and moved back |

## Open questions
- Should "Poll for messages" default to a 0 s visibility timeout (look without hiding), with a clear note that it still counts a receive? The AWS console defaults to the queue's own timeout. **Proposal:** default to the queue's timeout, like AWS, with 0 s as a one-click option.

## Built
- **Both APIs:** Next.js (`web/src/server/sqs`, `web/src/app/api/v1/sqs`) and Rust (`backend/crates/sqs`). The 26 SQS steps in `scripts/api-parity.py` match: the whole scenario is 75 of 75 steps.
- **UI** (`/sqs`, `/sqs/:name`):
  - **Queue list:** live counts, dead-letter links, Purge with a 60 s cool-down, Delete, and Create queue (type, timeouts, optional DLQ of the same type).
  - **Queue page, details:** counts, settings in human units, a copyable URL and ARN, tags.
  - **Send message:** FIFO group and dedup IDs, delay, typed attributes.
  - **Receive messages:** the "Polling is not read-only" warning, plus visibility, wait and max options, a message viewer, and delete.
  - **Dead-letter queue:** its source queues, "Start DLQ redrive", and the task status.
- **Decision:** Poll defaults to the queue's own visibility timeout (as AWS does), with "0 seconds: return at once" one choice away.
