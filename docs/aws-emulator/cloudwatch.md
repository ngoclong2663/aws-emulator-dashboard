# Amazon CloudWatch in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-07) in Docker on macOS, with the AWS CLI v1. Lines marked **measured** come from our own probes. CloudWatch Logs is covered here too.

## 1. What CloudWatch is, in one minute
CloudWatch is AWS's monitoring service. It has three parts that work together.

- **Metrics** are numbers over time. Each belongs to a **namespace** (`AWS/SQS` for a service, or your own such as `MyApp`), has a **name** (`ApproximateNumberOfMessagesVisible`) and **dimensions** that say which resource it describes (`QueueName=orders`). You read a metric as a **statistic** (Sum, Average, Minimum, Maximum, SampleCount, or a percentile) over a **period** (60 s, 5 min…).
- **Alarms** watch one metric (a **metric alarm**) or other alarms (a **composite alarm**) and are in one of three states: `OK`, `ALARM` or `INSUFFICIENT_DATA`. A metric alarm compares each period's statistic with a **threshold** and goes to `ALARM` when **M out of the last N** periods cross it. **Missing data** is treated as `missing`, `notBreaching` (good), `breaching` (bad) or `ignore`. On each change of state the alarm runs its **actions**: notify an SNS topic, scale an Auto Scaling group, stop or reboot an EC2 instance. State changes also go to **EventBridge**.
- **Logs** come in **log groups** (one per application or Lambda function: `/aws/lambda/<name>`), split into **log streams** (one per writer). A group's **retention** decides how long lines are kept. A **metric filter** turns matching lines into a metric, so an alarm can count errors. A **subscription filter** streams lines to Kinesis, Firehose or Lambda. **Logs Insights** is a query language over log groups (`fields`, `filter`, `stats`, `sort`).

**Dashboards** put graphs of metrics on one page. **Anomaly detection** learns a metric's normal band.

## 2. How the API works
Two services. CloudWatch (`monitoring`) speaks the query protocol (JSON in recent SDKs); CloudWatch Logs (`logs`) speaks JSON.

| Group | Operations |
|---|---|
| Metrics | `PutMetricData`, `ListMetrics`, `GetMetricData` (several metrics and metric math in one call), `GetMetricStatistics` (one metric) |
| Alarms | `PutMetricAlarm`, `PutCompositeAlarm`, `DescribeAlarms`, `DescribeAlarmHistory`, `SetAlarmState`, `DeleteAlarms`, `EnableAlarmActions` / `DisableAlarmActions` |
| Dashboards | `PutDashboard`, `GetDashboard`, `ListDashboards`, `DeleteDashboards` |
| Log groups and streams | `CreateLogGroup`, `DescribeLogGroups`, `PutRetentionPolicy`, `DeleteRetentionPolicy`, `CreateLogStream`, `DescribeLogStreams` |
| Log lines | `PutLogEvents`, `GetLogEvents` (one stream), `FilterLogEvents` (a group, with a filter pattern) |
| Filters | `PutMetricFilter`, `DescribeMetricFilters`, `DeleteMetricFilter`, `PutSubscriptionFilter`, `DescribeSubscriptionFilters` |
| Logs Insights | `StartQuery`, then `GetQueryResults` until the status is `Complete` |

**Filter patterns** (metric filters and `FilterLogEvents`): a word matches lines containing it (`ERROR`); several words must all appear (`ERROR payment`); `?ERROR ?WARN` matches either; quotes match a phrase. A pattern in braces reads JSON lines: `{ $.latency > 500 }`, `{ $.level = "error" }`.

## 3. What AWS Emulator gives you
**Alarms are evaluated and their actions run**, so the classic exam setups (a backlog alarm that notifies a topic, errors counted from logs) can be watched end to end on your machine.

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Metrics | `PutMetricData` (standard and 1-second resolution), `ListMetrics` with dimensions, `GetMetricStatistics` and `GetMetricData`, including metric math (`o*2`), work |
| Service metrics | The emulator publishes **AWS/SQS** (`ApproximateNumberOfMessagesVisible`, `NumberOfMessagesSent`, age of the oldest message…), **AWS/SNS** (published, delivered), **AWS/Logs** (incoming events and bytes) and **AWS/Usage**. The console also reads AWS/CloudFront, AWS/Route53 and AWS/Lambda |
| Alarm evaluation | About **every 30 s**. `INSUFFICIENT_DATA` → `ALARM` 30 s after a datapoint over the threshold, with AWS's reason text: "Threshold Crossed: 1 out of the last 1 datapoints [55.0 …] was greater than the threshold (10.0)". A datapoint under it brings `OK` |
| Actions | An SNS action delivered AWS's JSON alarm message to a subscribed queue. The history records "Successfully executed action arn:aws:sns:…" |
| Delivery | A subscribed queue **without a policy letting the topic send gets nothing**, while the history still says "Successfully executed action": the entry means SNS took the message, not that it arrived |
| Missing data | `breaching` on a silent metric → `ALARM`, "no datapoints were received for 1 period and 1 missing datapoint was treated as [Breaching]". With `notBreaching`, an alarm in `ALARM` stayed there for 2.5 minutes after its data stopped: like AWS, it looks back past missing periods before deciding |
| `SetAlarmState` | Works and runs the actions; the next evaluation sets the state its data says |
| Composite alarms | Evaluated, with a reason ("the composite alarm's rule evaluated to FALSE, so the alarm is in OK state"). `PutCompositeAlarm` refuses a rule naming an alarm that doesn't exist, and `DeleteAlarms` refuses to delete an alarm a composite alarm names ("Cannot delete … as there are composite alarm(s) depending on it"), as on AWS |
| EventBridge | Alarm state changes arrive as `aws.cloudwatch` "CloudWatch Alarm State Change" events |
| Dashboards | `PutDashboard` validates and stores the body; `ListDashboards` returns size and date |
| Log groups | Groups, retention, streams, `PutLogEvents`, `GetLogEvents`. `storedBytes` stays **0** whatever is written |
| Search | `FilterLogEvents` with text patterns (`ERROR`) and JSON patterns (`{ $.latency > 500 }`). A malformed pattern is refused with a message ("If a filter pattern starts with '{' it must end with '}'") |
| Metric filters | Matching lines publish the metric: `P21/Logs AppErrors` appeared after one `ERROR` line. A value field (`$.latency`) works |
| Logs Insights | Runs (`fields … \| filter @message like /ERROR/ \| sort @timestamp desc`, `stats count(*) by bin(1m)`), completes within a second for small groups, and returns rows with `@ptr` and statistics (records matched and scanned). A syntax error fails `StartQuery` with the parser's message |

### Known gaps
- **`GetMetricData` returns one unit.** When a metric holds datapoints sent with different units (`Count` and none, say), it returns only the `Count` ones and drops the rest (measured). On AWS, a query without a unit returns all of them. `GetMetricStatistics` lists each unit separately. Send a metric's values in one unit; the console's test value reuses the metric's unit for this reason.
- **Anomaly detection:** detectors are created and stay `PENDING_TRAINING`.
- **Subscription filters deliver nothing.** One to a Kinesis stream needs a role (as on AWS) and is accepted, but no line reached the stream.
- **Route 53 health checks on an alarm** (`CLOUDWATCH_METRIC`) have no observations.
- **At most 20,000 metrics**, cleared only by a restart (measured 2026-12-01, when repeated test runs filled an emulator). Reuse metric names in tests.
- Not probed: X-Ray, Contributor Insights, Synthetics, RUM, metric streams.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
# a custom metric and an alarm that notifies a topic
aws cloudwatch put-metric-data --namespace MyApp --metric-data "MetricName=Orders,Dimensions=[{Name=Env,Value=prod}],Value=5,Unit=Count"
aws cloudwatch put-metric-alarm --alarm-name orders-high --namespace MyApp --metric-name Orders \
  --dimensions Name=Env,Value=prod --statistic Sum --period 60 --evaluation-periods 3 --datapoints-to-alarm 2 \
  --threshold 10 --comparison-operator GreaterThanThreshold --treat-missing-data notBreaching \
  --alarm-actions arn:aws:sns:us-east-1:000000000000:alerts
aws cloudwatch describe-alarms --alarm-names orders-high --query 'MetricAlarms[0].[StateValue,StateReason]' --output text
aws cloudwatch set-alarm-state --alarm-name orders-high --state-value ALARM --state-reason "testing the actions"
aws cloudwatch describe-alarm-history --alarm-name orders-high --query 'AlarmHistoryItems[].[Timestamp,HistorySummary]' --output text

# logs, a metric filter and Logs Insights
aws logs create-log-group --log-group-name /myapp/web
aws logs put-retention-policy --log-group-name /myapp/web --retention-in-days 7
aws logs create-log-stream --log-group-name /myapp/web --log-stream-name web-1
aws logs put-metric-filter --log-group-name /myapp/web --filter-name errors --filter-pattern ERROR \
  --metric-transformations metricName=Errors,metricNamespace=MyApp/Logs,metricValue=1,defaultValue=0
aws logs put-log-events --log-group-name /myapp/web --log-stream-name web-1 \
  --log-events "[{\"timestamp\":$(($(date +%s)*1000)),\"message\":\"ERROR GET /pay 500\"}]"
aws logs filter-log-events --log-group-name /myapp/web --filter-pattern ERROR --query 'events[].message' --output text
aws logs start-query --log-group-name /myapp/web --start-time $(($(date +%s)-600)) --end-time $(date +%s) \
  --query-string 'fields @timestamp, @message | filter @message like /ERROR/ | sort @timestamp desc'
aws logs get-query-results --query-id <id>
```

### Terraform (a sketch, not applied in our probes)
```hcl
resource "aws_cloudwatch_metric_alarm" "backlog" {
  alarm_name          = "orders-backlog"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.orders.name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_log_group" "web" {
  name              = "/myapp/web"
  retention_in_days = 7
}
```
Add `cloudwatch` and `logs` = `"https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
**CloudWatch** (`/cloudwatch`, epic 21) has Alarms, Metrics and Dashboards in its side navigation, and Log groups and Logs Insights under Logs.

- **Alarms** (`/cloudwatch`): every metric and composite alarm, those in alarm first, with its condition ("Sum of Orders > 10 for 2 of 3 periods of 1 min" or the composite rule) and its number of actions. Filter by name or state. Create a metric alarm.
- **An alarm's page** (`/cloudwatch/alarm?name=`):
  - **Why it is in this state:** CloudWatch's reason, then sentences on how the alarm decides (the M out of N rule, the missing data treatment) and whether its notifications arrive. A graph shows the alarm's metric over its recent periods, with the threshold and the datapoints that cross it. It has a crosshair, arrow-key reading and a table view.
  - **Notifications:** each action, followed to its SNS topic and to each subscription, with epic 19's delivery check (queue policy, function permission, the queue's key, pending confirmation). A missing topic, a topic without subscriptions and a refusing queue are all called out.
  - **Alarms in the rule** (composite): each child with its state.
  - **History:** the last 20 entries.
  - **Set state** (with a warning that the actions run), **Edit** (metric alarms; the dialog shows the first SNS action for ALARM and for OK and keeps any others) and **Delete**.
- **Metrics** (`/cloudwatch/metrics`): namespaces with their metric counts, a namespace's metrics with dimensions (the first 500), and a graph of one (statistic, period, last 1 h, 3 h or 1 day; refreshed every 30 s). For your own namespaces, **Send a test value** (one datapoint now, in the metric's existing unit). **Create alarm** from a graph fills in the metric.
- **Dashboards:** name, size and last change. The console doesn't draw them.
- **Log groups** and **a group's page** (`/cloudwatch/log-groups/view?name=`): retention (editable), encryption, metric filters (create, delete), subscription filters (with the note that the emulator delivers nothing), the 50 streams with the latest lines and a stream's last 100 lines. **Search log group** runs a filter pattern over the last 1 h, 3 h or 1 day, shows the newest 200 matches and the count, and can turn the pattern into a metric filter.
- **Logs Insights** (`/cloudwatch/insights`): pick up to 10 groups, write or pick an example query, and run it. The API waits up to 6 seconds and answers 504 `QUERY_TIMEOUT` with the query ID if it is still running.
- **Home and tags:** the home page counts alarms and log groups; resources by tag link alarms and log groups to these pages.

## 6. Practical rules
1. Match dimensions exactly: an alarm on `QueueName=orders` watches nothing if the metric is published with another dimension set.
2. Pick the missing-data treatment on purpose: `notBreaching` for counts that are absent when all is well (errors), `breaching` for heartbeats.
3. Give an error metric filter a default value of 0, so the alarm sees 0 instead of missing data.
4. Test an alarm's notification with Set state, then check the subscriber received it: the alarm's history only proves that SNS took the message.
5. Restart the emulator when it nears 20,000 metrics.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon CloudWatch user guide](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/): [alarms](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html), [missing data](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html), [composite alarms](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Create_Composite_Alarm.html)
- [CloudWatch Logs user guide](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/): [filter pattern syntax](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/FilterAndPatternSyntax.html), [Logs Insights query syntax](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_QuerySyntax.html)
- Our probe scripts (AWS CLI), 2026-12-07
