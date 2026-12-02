# EventBridge in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-01) in Docker on macOS, in separate emulators, with the AWS CLI v2 and Terraform (provider 5.x). Everything here is **measured** by our own probes, unless it says otherwise.

## 1. In short
**Yes. Rules match, and events are really delivered**, to every target we tried.

- **Fidelity (1.0.635):** EventBridge 923 of 1,006 checks pass (**91%**), Scheduler 202 of 204 (**99%**), Pipes 182 of 190 (**95%**).

## 2. Rules and targets
| | |
|---|---|
| Patterns | `source`, exact values, `numeric`, `prefix`, `exists: false`: the right events pass and the others don't. `test-event-pattern` works |
| Targets that received the event | SQS, Lambda, SNS, CloudWatch Logs, Step Functions (which ran its Lambda), another event bus, an API destination (HTTP, to a function URL) |
| Input transformer | Works, with `<aws.events.rule-name>` |
| **Permissions are checked**, as on AWS | Lambda needs `add-permission`, SNS and SQS a policy for `events.amazonaws.com`, Logs a resource policy. Without it nothing arrives, and no error says so |
| Disabled rule | Delivers nothing |
| Dead-letter queue of a target | Receives what can't be delivered |
| Archive and replay | Work. Replayed events have `replay-name` |
| Pattern operators that match correctly | Also `suffix`, `wildcard`, `anything-but`, `cidr`, `equals-ignore-case` and `$or` |
| Refused as on AWS | Bad names, patterns, `rate` and `cron` expressions, a schedule on a custom bus, a target without its role, more than 5 targets on a rule, more than 10 events in a call, a `source` that starts with `aws.`, deleting the default bus, a bus with rules or a rule with targets |
| Accepted without a word | A target that doesn't exist, and an event for a bus that doesn't exist (it gets an event ID and is lost) |
| Metrics (`AWS/Events`) | Per bus and rule: `MatchedEvents`, `TriggeredRules`, `InvocationAttempts`, `SuccessfulInvocationAttempts`, `FailedInvocations` (only once a delivery has failed). See [Metrics have a limit](#metrics-have-a-limit) |
| Bus names | Can't hold a slash |
| Archives | Make a rule of their own, `Events-Archive-<name>`, managed by AWS |
| Connections | Keep their secret: the value is never returned |
| Events from AWS services | S3 "Object Created" arrives. Others weren't tried |

### Queue policies
The emulator enforces a queue's policy on deliveries (each checked by whether the event arrived):

| Statement | Delivers |
|---|---|
| `Service: events.amazonaws.com`, or `"*"`, or `AWS: "*"` as the principal | Yes |
| `sqs:SendMessage` or `sqs:*`, on that queue | Yes |
| Condition on `aws:SourceArn` (`ArnEquals`, `ArnLike`) or `aws:SourceAccount` (`StringEquals`) that fits | Yes |
| The same with another rule or another account, another action, another queue, another service, or the account's root as the principal | No |
| No policy | No |

### Metrics have a limit
**The emulator holds 20,000 metrics in all, for every service together** (a metric with other dimensions is another one). There is no way to delete one. When it is full:

- `PutMetricData` answers `LimitExceeded`: "this emulator holds at most 20000 metric time series".
- Services say nothing. A new rule gets no metrics at all, and a rule that only succeeded before gets no failure count when it starts failing. Metrics that exist go on counting.
- A new alarm on a new resource would wait for data that never comes.
- Only a restart empties it, and with it everything else.

Normal use doesn't get there. Many short-lived resources do: each queue and rule leaves its metrics behind. Our tests filled one emulator in 32 hours. `list-metrics` counts them.

## 3. Schedules and pipes
| | |
|---|---|
| Rule with `rate(1 minute)` | Runs about every minute |
| Scheduler `rate(1 minute)` and `at(…)` | Run. Time zones and roles are validated, `ActionAfterCompletion: DELETE` deletes, and deleting a group deletes its schedules |
| Pipe from SQS to Lambda | Delivers in about 1 s |
| `cron(…)` | Accepted and validated. Whether it runs on time wasn't tried |
| Flexible windows, enrichment in pipes | Not tried |

Everything, schedules too, is lost when the emulator stops.

## 4. Terraform
Bus, rule, target, archive, permission and Scheduler schedule apply at once, show no drift, and destroy.

## 5. 1.0.961
Rules and targets gave the same results. Two things were not confirmed there: the `at(…)` schedule (our check came too early) and the API destination (its function URL answered 403, see [lambda.md](lambda.md)).

## 6. Limits that come from elsewhere
- An API destination reaches only the emulator's own addresses, as far as we tried. Other hosts weren't tried.
- A target Lambda has Lambda's limits: Node.js and Python only, no database, no internet.

## 7. In the console
- **Rules** (`/eventbridge/rules`), event buses, archives and **schedules** are shown with their targets. Read only.
- A queue target says whether the queue's policy lets the rule send. When it doesn't, the missing statement is shown, ready to copy. The console reads the policy the way the table above says, and answers "can't tell" for the rest (a role, `NotAction`, other conditions).
- A Lambda target says the same from the function's policy, which the emulator enforces the same way (measured, with `SourceArn`), links to the function, and shows the `add-permission` command when it is refused.
- **Send event** (`/eventbridge/send`) first asks the emulator which rules match (`TestEventPattern`), then sends, then watches for failed deliveries for 12 s.
- **Failed deliveries, last hour:** the number; 0 only when every attempt succeeded; "No record" when nothing was recorded, because no event came or because the metrics are full.
- Inputs of targets and schedules can hold secrets: they are read only when asked for, and are in no list.

## Sources
- Our probes, 2026-12-01
- [What is AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html): nothing about EventBridge
- [AWS Emulator releases](https://github.com/aws/aws-emulator/releases) (fidelity scores)
