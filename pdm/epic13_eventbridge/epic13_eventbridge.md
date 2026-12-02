# Epic 13: EventBridge

| | |
|---|---|
| **Status** | M1 and M2 built (2026-12-01), in both APIs and the console. M3 to be decided |
| **Goal** | A developer who creates event buses, rules and schedules with Terraform can see them, send an event, and find out which rules it matches and why it didn't arrive |
| **Depends on** | Epic 5 (SQS, the most common target), Epic 12 (navigation) |
| **Background** | [docs/aws-emulator/eventbridge.md](../../docs/aws-emulator/eventbridge.md) |

## Recommendation
**M1 and M2 are built. Decide about M3 after using them with your Terraform. Skip M4.**

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: See** | **Done** | Delivery works for every target we tried, so what the console shows is what happens |
| **M2: Send and explain** | **Done** | An event that doesn't arrive gives no error, on AWS either. The console can say which rules match it and whether delivery failed |
| **M3: Manage** | Maybe | Create, change and delete rules and schedules. Terraform covers it |
| **M4: Watch events live** | **No** | It needs a rule and a queue made behind your back on your bus. An archive, or a rule to a log group, does it openly |

## Important limitation
Every EventBridge page says so:

> AWS Emulator really delivers events. Targets have the emulator's limits: a Lambda function runs only Node.js or Python, without a database or the internet. Schedules are lost when the emulator stops.

## Emulator facts this epic relies on (measured on 1.0.635)
| Fact | Design impact |
|---|---|
| Permissions of targets are checked, and a refused delivery says nothing to the sender | M2: the rule's page shows failed deliveries |
| CloudWatch `AWS/Events` counts failures, attempts and successes per bus and rule | M2 shows the failures of the last hour |
| **The emulator holds 20,000 metrics, then counts nothing new and says nothing** (found while proving M2) | "0 failures" is shown only when every attempt succeeded. Otherwise "No record" |
| `TestEventPattern` agrees with delivery, with `prefix`, `suffix`, `wildcard`, `anything-but`, `cidr`, `numeric`, `exists`, `equals-ignore-case` and `$or` | M2: "which rules match" asks the emulator for each enabled rule. The console has no matcher of its own |
| `PutEvents` answers per entry. An unknown bus still gets an event ID, and the event is lost | M2: both APIs check that the bus exists before sending |
| A `source` that starts with `aws.` is refused, and so is a `detail` that isn't a JSON object | Shown next to the field, from the API's answer |
| A target that doesn't exist is accepted | M1: a target whose queue doesn't exist is marked. Only queues are checked |
| An archive makes a rule, `Events-Archive-<name>`, managed by AWS | Shown as managed. M3 must not touch it |
| `PutRule` with an existing name replaces the rule | M3: both APIs refuse to create over one |
| A rule with targets and a bus with rules can't be deleted. Deleting a schedule group deletes its schedules | M3: the dialog names them |
| Pattern, schedule expression, time zone and role are validated as on AWS. At most 5 targets per rule | M3: the emulator's message is shown |
| `UpdateSchedule` replaces everything that isn't repeated | M3: both APIs read the schedule first, and send all of it back |
| A schedule's input, a rule's input and a connection can hold secrets. A connection's secret value is never returned | Inputs are hidden until asked for. Connections show their name, type and state only |
| `list-rules` pages | Both APIs read every page |
| Nothing here uses a VPC | No protection milestone is needed |

## Scope
**In scope**
- **M1:** Event buses, rules (pattern or schedule, targets, input, dead-letter queue, retry), schedules and their groups (Scheduler), archives (read only). Links to SQS queues. An EventBridge tile, side navigation, search entry and home count.
- **M2:** "Send event" on a bus: source, detail type, JSON detail. Before sending, the rules that match and those that don't. After sending, the event ID. On a rule's page: failed deliveries in the last hour, and what each kind of target needs (a queue policy, `add-permission`, a role). For queues, the policy itself is read and the missing statement is shown, ready to copy.
- **M3 (to be decided):** create, change, enable, disable and delete rules with SQS and event bus targets, and schedules with SQS targets. Turn a schedule on or off.

**Out of scope**
- Pipes, API destinations, connections (except their names), partner event sources, schema registry, global endpoints, cross-account permissions, EventBridge v2 buses, replays.
- Lambda pages: Lambda isn't in the console. A Lambda target shows its name, without a link.

## User stories
- **EB-1:** List event buses with the number of rules, and open one.
- **EB-2:** List rules of every bus, with state, pattern or schedule, and targets.
- **EB-3:** Open a rule: its pattern, targets with input or transformer, role, dead-letter queue and retries. Follow a target to its queue.
- **EB-4:** List schedules by group; open one: expression, time zone, state, target, input, what happens after it ends.
- **EB-5:** Send an event to a bus, and see first which rules match it.
- **EB-6:** On a rule, see that deliveries failed, and what the target is missing.
- **EB-7 (M3):** Create, change, enable, disable and delete a rule or a schedule.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/events/buses` | `ListEventBuses`, `ListRules` |
| GET | `/events/rules[?bus=]`, `/events/rules/detail?bus=&name=` | `ListRules`, `DescribeRule`, `ListTargetsByRule`; M2: `GetMetricData`, `GetQueueAttributes` |
| GET | `/events/rules/input?bus=&name=&target=` | `ListTargetsByRule`. Never cached: an input may hold a secret |
| POST | `/events/match` (`{ bus, source, detailType, detail }`) | `TestEventPattern` for each rule (M2). It changes nothing |
| POST | `/events/send` (the same body) | `DescribeEventBus`, `PutEvents` (M2) |
| GET | `/events/archives` | `ListArchives`, `DescribeArchive` |
| GET | `/scheduler/schedules[?group=]`, `/scheduler/schedules/detail?group=&name=` | `ListScheduleGroups`, `ListSchedules`, `GetSchedule` |
| GET | `/scheduler/schedules/input?group=&name=` | `GetSchedule`. Never cached |

A name is sent as a query parameter, because a rule's name may hold a dot and is only unique on its bus. Inputs are in no list and no details.

`failedLastHour` is a number, or null when the emulator can't say.

New error codes: `BUS_NOT_FOUND`, `RULE_NOT_FOUND`, `TARGET_NOT_FOUND`, `SCHEDULE_NOT_FOUND`, `SCHEDULE_GROUP_NOT_FOUND` (404), `INVALID_EVENT` (400). M3 adds its own.

## Build plan
1. Measure the memory to compile `aws-sdk-eventbridge`, `aws-sdk-scheduler` and (M2) `aws-sdk-cloudwatch` before adding them, one at a time, and use the `aws-sdk-ec2` profile for those above 1 GB.
2. M1: both APIs with `parity-*` steps, then the pages (`/eventbridge/rules`, `/eventbridge/buses`, `/eventbridge/schedules`, `/eventbridge/archives`), following the steps of [Epic 12](../epic12_console_home/epic12_console_home.md).
3. M2. `make parity` sends an event through a real rule to a queue, with and without the queue's policy, and checks that both APIs say the same before and after.
4. Prove M2's answers by breaking them: a wrong pattern, a missing policy, a disabled rule and an unknown bus must each give a different, right explanation.
5. Add to `infra/terraform-example`: a bus, a rule to the existing queue, its queue policy, and a schedule. Nothing that exists is replaced.
6. Browser tests, design checks, docs.

## Built (M1)
- Pages for rules, one rule, event buses, archives, schedules and one schedule. A tile, a favorite, a search entry and two counts on Console Home.
- Targets link to their queue. A queue that doesn't exist is marked. Inputs are read only when asked for.
- **Terraform example:** a bus, a rule to the jobs queue with its queue policy, and a disabled schedule with its role.

## Built (M2)
- **Send event**: which rules match and which don't, with or without sending. After sending: the event ID, and the deliveries that fail.
- **Why it didn't arrive:** no rule matched, the rule is disabled, it has no targets, the queue doesn't exist, the queue's policy refuses, the delivery failed, or the emulator recorded nothing. A refused queue shows the statement to add.
- `make parity` compares what the console says with what arrives: 16 queue policies, 14 of them by delivery. For the other two the console answers "can't tell".
- **Proven by breaking it:** 19 changes in each API, one at a time. Parity failed every time, in that API only. The first proof of the failure count was void, because the emulator's metrics had filled up; that showed the bug, and the count was rewritten and proven again.
- `make parity` says when the emulator's metrics are full, and then expects "No record". Each run adds hundreds, so run it against a separate emulator when it is run often.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: See | EB-1 to EB-4 | Rules and schedules made by Terraform show with their targets |
| M2: Send and explain | EB-5, EB-6 | An event that doesn't arrive can be explained from the console alone |
| M3: Manage | EB-7 | A rule can be created, changed, disabled and deleted, and the event stops or arrives |
