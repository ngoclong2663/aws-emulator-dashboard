# Epic 21: CloudWatch pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-07) |
| **Goal** | A developer or learner can see the metrics their resources and code publish, see why an alarm is in its state and whether its notification arrives, and find, count and alarm on lines in their logs |
| **Depends on** | Epic 5 (SQS: the classic backlog alarm), Epic 13 (EventBridge: alarm state change events), Epic 14 (Lambda: its log groups), Epic 19 (SNS: an alarm's actions and their delivery check), Epic 12 (navigation), Epic 18 (unit 13 of the course) |
| **Background** | The probe below and [docs/aws-emulator/cloudwatch.md](../../docs/aws-emulator/cloudwatch.md) |

## Why
Unit 13 (operations) teaches metrics, alarms, logs and dashboards, and its monitoring lesson has no **Try it**: the console has no CloudWatch page. Alarms, missing-data treatment, composite alarms, metric filters and Logs Insights are frequent exam questions, and the probe shows the emulator **evaluates alarms and runs their actions**: an alarm over a queue's backlog really goes to `ALARM` and its SNS notification really reaches a queue. Other pages already read CloudWatch for one number each (SNS deliveries, CloudFront requests, Route 53 health); nothing shows metrics, alarms or logs as such.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The doc** | **Yes, first** | `docs/aws-emulator/cloudwatch.md` with the facts below |
| **M1: See** | **Yes** | **Metrics:** namespaces, metrics and their dimensions, a graph of one metric (statistic, period, last 1 h, 3 h or 1 day). **Alarms:** metric and composite, with state, reason, threshold, actions and history. **Log groups:** retention, stored bytes, metric and subscription filters; streams; recent events. Tiles, navigation, search, home counts |
| **M2: Act and explain** | **Yes** | **Why this state:** the alarm's datapoints in its evaluation window against the threshold (a graph with the threshold line), how missing data was treated, and the history. **Will it notify:** each action's topic and whether its subscriptions get the message (epic 19's check). **Send a test value** to a custom metric, and **set the alarm's state** to test its actions. **Logs:** search a group with a filter pattern (text or JSON), and run a Logs Insights query |
| **M3: Change state** | **Yes, small** | Create, edit and delete a metric alarm (metric, statistic, period, threshold, M out of N datapoints, missing data, SNS actions). Create and delete a metric filter. Set a group's retention |
| **M4: The course** | **Yes** | Try it steps in unit 13's monitoring lesson: an alarm on a queue's backlog that notifies a topic; errors counted from a log group by a metric filter, with an alarm on the count |
| Dashboards | **No, list only** | `PutDashboard` works, but a dashboard editor is a large piece of UI for little exam value. M1 lists them with their widget count |
| Anomaly detection | **No** | The detector stays `PENDING_TRAINING` (measured); the lesson explains it |
| Subscription filters delivering | **No** | Accepted, but nothing reached the Kinesis stream (measured). M1 lists them and says the emulator doesn't deliver |
| X-Ray, Contributor Insights, Synthetics, RUM | **No** | Not probed; the lesson covers them |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-07)
| Fact | Design impact |
|---|---|
| `PutMetricData` (standard and 1-second resolution), `ListMetrics` with dimensions, `GetMetricStatistics` (Sum, Average, SampleCount) and `GetMetricData` with **metric math** (`o*2`) work | M1's graph reads `GetMetricData`; M2 sends a test value |
| Services publish their own metrics: **AWS/SQS** (`ApproximateNumberOfMessagesVisible`, `NumberOfMessagesSent`, age of the oldest message, …), **AWS/SNS** (published, delivered), **AWS/Logs** (incoming events and bytes), **AWS/Usage**. Others already used by the console: AWS/CloudFront, AWS/Route53, AWS/Lambda | M1 groups metrics by namespace; the backlog Try it uses AWS/SQS |
| **Alarms are evaluated**, about every 30 s: `INSUFFICIENT_DATA` → `ALARM` 30 s after a datapoint over the threshold, with AWS's reason text ("Threshold Crossed: 1 out of the last 1 datapoints [55.0 …] was greater than the threshold (10.0)"); a datapoint under it → `OK` | M2 shows the reason and draws the datapoints against the threshold |
| **Alarm actions run**: the SNS action delivered AWS's JSON alarm message to a subscribed queue; the history records "Successfully executed action arn:aws:sns:…" | M2's "will it notify" follows the action to the topic and its subscriptions |
| `treat-missing-data breaching` on a silent metric → `ALARM` "no datapoints were received for 1 period and 1 missing datapoint was treated as [Breaching]". With `notBreaching`, an alarm in `ALARM` stayed there for 2.5 minutes after its data stopped (AWS also looks back past missing periods) | M2 says which treatment applied; the doc notes the lookback |
| `SetAlarmState` works and runs the actions | M2 tests an alarm's actions without real data |
| **Composite alarms** are evaluated, with a reason ("… transitioned to INSUFFICIENT_DATA … the composite alarm's rule evaluated to FALSE, so the alarm is in OK state") | M1 shows the rule and its children's states |
| **Alarm state changes reach EventBridge** (`aws.cloudwatch`, "CloudWatch Alarm State Change") | M1 links to rules that match them; the lesson's "alarm → EventBridge → automation" is real |
| A Route 53 `CLOUDWATCH_METRIC` health check on an alarm has **no observations** | Route 53's page shows such a check as unknown; noted in the doc |
| Anomaly detectors are created and stay `PENDING_TRAINING` | Not built |
| `PutDashboard` validates and stores; `ListDashboards` returns size and date | M1 lists dashboards |
| Logs: groups, retention, streams, `PutLogEvents`, `FilterLogEvents` with **text and JSON patterns** (`ERROR`, `{ $.latency > 500 }`) | M2's search |
| **Metric filters** turn matching lines into a metric (`P21/Logs AppErrors` appeared after one `ERROR` line) | M3 creates them; the errors Try it alarms on one |
| **Logs Insights** runs (`fields … \| filter @message like /ERROR/ \| sort @timestamp desc`) and returns rows with `@ptr` | M2 runs a query |
| A subscription filter to Kinesis needs a role (as on AWS), is accepted, and **delivers nothing** | M1 lists them with a note |
| The emulator keeps at most 20,000 metrics, cleared only by a restart (measured 2026-12-01) | M2's test values go to one metric; parity steps reuse names |

## Scope
- **M0:** `docs/aws-emulator/cloudwatch.md` (what CloudWatch is, how the APIs work, the facts above, using it with the CLI and Terraform, gaps).
- **M1:** Metrics: namespaces with counts; a namespace's metrics with their dimensions; one metric's graph (statistic, period, range), drawn as a small SVG line chart with no new dependency, following the dataviz skill. Alarms: metric and composite, with state, reason, metric or rule, threshold and comparison, M out of N, missing data, actions (linked to topics), last change, history. Dashboards: name, size, last change. Log groups: retention, stored bytes, KMS key, metric filters, subscription filters; streams by last event; a stream's recent events.
- **M2:** Why this state (datapoints in the window with the threshold, the treatment of missing data, the history). Will it notify (topic → subscriptions → delivery check from epic 19). Send a test value (custom namespaces only). Set state (with a warning that actions run). Filter pattern search over a group (FilterLogEvents) with the number of matches. Logs Insights (query, time range, results table, status).
- **M3:** Metric alarm form (create and edit) and delete; metric filter create and delete; retention.
- **M4:** Unit 13 monitoring Try its: (1) an SQS queue, an alarm on `ApproximateNumberOfMessagesVisible` > 5 that notifies an SNS topic subscribed by a second queue: send messages, watch `ALARM` and the notification, receive them, watch `OK`; (2) a log group with a metric filter on `ERROR`, an alarm on its metric, log lines sent with the CLI, the alarm firing. Update the note that the console has no CloudWatch page, if any.

## User stories
- **CW-1:** See what metrics exist and graph one.
- **CW-2:** See every alarm, why it is in its state, and whether its notification arrives.
- **CW-3:** Find lines in a log group with a filter pattern or a Logs Insights query.
- **CW-4 (M3):** Create or change an alarm, a metric filter, or a group's retention.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/cloudwatch/metrics?namespace=` | `ListMetrics` (namespaces with counts when no namespace) |
| POST | `/cloudwatch/metrics/data` (`{ namespace, name, dimensions, stat, period, minutes }` → `{ points: [{ t, v }] }`) | `GetMetricData` |
| POST | `/cloudwatch/metrics/put` (`{ namespace, name, dimensions, value, unit? }`, not `AWS/…`) | `PutMetricData` |
| GET | `/cloudwatch/alarms` | `DescribeAlarms` (metric and composite) |
| GET | `/cloudwatch/alarms/detail?name=` | `DescribeAlarms`, `DescribeAlarmHistory`, `GetMetricData` for the window, the topics' subscriptions and their delivery check |
| PUT, DELETE | `/cloudwatch/alarms` (M3) | `PutMetricAlarm`, `DeleteAlarms` |
| POST | `/cloudwatch/alarms/state` (`{ name, state, reason }`) | `SetAlarmState` |
| GET | `/cloudwatch/dashboards` | `ListDashboards` |
| GET | `/logs/groups` | `DescribeLogGroups` |
| GET | `/logs/groups/detail?name=` | `DescribeLogGroups`, `DescribeMetricFilters`, `DescribeSubscriptionFilters`, `DescribeLogStreams` |
| GET | `/logs/events?group=&stream=` | `GetLogEvents` |
| POST | `/logs/search` (`{ group, pattern, minutes }`) | `FilterLogEvents` |
| POST | `/logs/insights` (`{ groups, query, minutes }` → `{ status, fields, rows }`) | `StartQuery`, `GetQueryResults` (polled by the API up to a few seconds) |
| PUT, DELETE | `/logs/metric-filters` (M3) | `PutMetricFilter`, `DeleteMetricFilter` |
| PUT | `/logs/retention` (M3) | `PutRetentionPolicy`, `DeleteRetentionPolicy` |

New error codes: `ALARM_NOT_FOUND`, `LOG_GROUP_NOT_FOUND`, `METRIC_FILTER_NOT_FOUND` (404); `ALARM_EXISTS` (409, saving a metric alarm under a composite alarm's name); `INVALID_PATTERN` (400, the API's message for a filter pattern or a query); `QUERY_TIMEOUT` (504, Insights still running, with `details.queryId`). CloudWatch's own refusals (such as deleting an alarm a composite alarm names) come as 400 `AWS_VALIDATION_ERROR` with its message.

A test value sent without a unit takes the metric's existing unit (`GetMetricStatistics` over the last day): the emulator's `GetMetricData` returns one unit when a metric holds several.

## Build plan
1. M0 doc.
2. M1 and M2, metrics and alarms, then logs: Next.js server and routes, pages, then the Rust API (background agent, as for epics 19 and 20) and parity steps. Alarm states depend on time: parity compares the configuration and the computed window, and sets states with `SetAlarmState` where it must compare them.
3. M3, then M4's Try it steps, each run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them: an alarm whose topic has a queue without a policy (the notification is lost, and the page says why), a missing-data alarm on a silent metric, a composite alarm whose child changes, a metric filter whose pattern matches nothing.
5. Browser tests, design checks, docs, navigation (epic 12's steps).

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The doc | – | `cloudwatch.md` holds the facts above |
| M1: See | CW-1, CW-2, CW-3 | Metrics, alarms, dashboards and log groups made by Terraform, the CLI or other services show with their parts |
| M2: Act and explain | CW-2, CW-3 | An alarm over a queue's backlog shows the datapoint that crossed the threshold and the notification it sent; a log search and an Insights query return the right lines |
| M3: Change state | CW-4 | An alarm and a metric filter can be made from the console |
| M4: The course | – | Unit 13's monitoring lesson has Try it steps on these pages, run on the emulator |

## What was built (2026-12-07)
- **M0:** [docs/aws-emulator/cloudwatch.md](../../docs/aws-emulator/cloudwatch.md), with three facts found while building: `GetMetricData` returns only one unit of a metric holding several, `storedBytes` stays 0, and `DeleteAlarms` refuses an alarm a composite alarm names (as AWS does).
- **M1–M3:** one **CloudWatch** service (decided: Logs in its side navigation, as AWS's console does): Alarms, Metrics, Dashboards, Log groups, Logs Insights. Both APIs (Rust: crates `cloudwatch` and `logs`), parity steps in `epic21`.
- **M2's explanations, proven by breaking them:** a subscribed queue without a policy gets nothing while the history says "Successfully executed action" (the page says the notification is lost and why); a missing topic; actions disabled; a silent metric with missing data treated as breaching; a composite alarm whose children change; a filter pattern that is malformed or matches nothing.
- **M4:** two Try its in unit 13's monitoring lesson (a backlog alarm that notifies a topic, with the inbox's missing policy found and fixed on the way; errors counted by a metric filter with an alarm on the count), run on the emulator from the lesson's own commands.
- **Also fixed:** `ConsoleSelect` ignored an option whose value is `""` ("Any state", "None", "Never expire", and the same in other services' dialogs, such as a Route 53 record's health check).
