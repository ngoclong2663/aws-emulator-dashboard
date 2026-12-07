You can't keep a system available if you can't see it. **CloudWatch** collects metrics and logs and acts on them, **X-Ray** follows a request across services, and **AWS Health** tells you when AWS itself has a problem that affects you. Exam questions name the signal and ask which tool collects it and what should happen next.

## CloudWatch metrics

- AWS services publish metrics for free, grouped by **namespace** (`AWS/EC2`) and **dimensions** (`InstanceId`).
- **EC2 basic monitoring** sends data every **5 minutes** at no charge. **Detailed monitoring** sends it every **minute**, for a fee. Faster scaling decisions need detailed monitoring.
- **Custom metrics** come from your code (`PutMetricData`) or the agent. **High-resolution** custom metrics go down to **1 second**.
- Retention: data under a minute for 3 hours, 1-minute data for 15 days, 5-minute data for 63 days, 1-hour data for **15 months**.

**Trap:** EC2 doesn't report **memory** or **disk space used**: the hypervisor can't see inside the guest. Install the **CloudWatch agent** to collect them, along with application log files.

## Alarms

An **alarm** watches a metric (or a math expression over metrics) and changes state: `OK`, `ALARM`, `INSUFFICIENT_DATA`. On a change it can:

- notify an **SNS** topic (email, SMS, Lambda, chat);
- run an **EC2 action**: stop, terminate, reboot or **recover** the instance;
- trigger an **EC2 Auto Scaling** policy;
- create a Systems Manager OpsItem or incident.

A **composite alarm** combines other alarms with AND/OR rules, so one page goes out instead of ten. **Anomaly detection** alarms learn a metric's normal band instead of a fixed threshold.

```tryit
{
  "title": "An alarm on a queue's backlog that notifies a topic",
  "href": "/cloudwatch",
  "steps": [
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a queue of orders, a topic, and a second queue subscribed to the topic as the team's inbox. Then create an alarm that goes off when more than 5 orders wait:",
      "code": "ORDERS=$(aws sqs create-queue --queue-name course-orders --query QueueUrl --output text)\nINBOX=$(aws sqs create-queue --queue-name course-inbox --query QueueUrl --output text)\nINBOX_ARN=$(aws sqs get-queue-attributes --queue-url $INBOX --attribute-names QueueArn --query Attributes.QueueArn --output text)\nTOPIC=$(aws sns create-topic --name course-alerts --query TopicArn --output text)\naws sns subscribe --topic-arn $TOPIC --protocol sqs --notification-endpoint $INBOX_ARN\naws cloudwatch put-metric-alarm --alarm-name course-orders-backlog \\\n  --namespace AWS/SQS --metric-name ApproximateNumberOfMessagesVisible \\\n  --dimensions Name=QueueName,Value=course-orders --statistic Maximum --period 60 \\\n  --evaluation-periods 1 --threshold 5 --comparison-operator GreaterThanThreshold \\\n  --alarm-actions $TOPIC --ok-actions $TOPIC"
    },
    "Open **CloudWatch**, then the alarm `course-orders-backlog`. **Why it is in this state** says how it decides, and that the queue `course-inbox` **refuses messages** from the topic: nothing lets SNS send to it, so every notification would be lost. **Notifications** shows the same under the subscriber.",
    {
      "text": "Give the inbox the policy it needs, then reload the alarm's page: the inbox now gets the notification.",
      "code": "cat > inbox-policy.json <<EOF\n{\"Policy\": \"{\\\"Version\\\":\\\"2012-10-17\\\",\\\"Statement\\\":[{\\\"Effect\\\":\\\"Allow\\\",\\\"Principal\\\":{\\\"Service\\\":\\\"sns.amazonaws.com\\\"},\\\"Action\\\":\\\"sqs:SendMessage\\\",\\\"Resource\\\":\\\"$INBOX_ARN\\\",\\\"Condition\\\":{\\\"ArnEquals\\\":{\\\"aws:SourceArn\\\":\\\"$TOPIC\\\"}}}]}\"}\nEOF\naws sqs set-queue-attributes --queue-url $INBOX --attributes file://inbox-policy.json"
    },
    {
      "text": "Put 8 orders in the queue:",
      "code": "for i in $(seq 1 8); do aws sqs send-message --queue-url $ORDERS --message-body \"order $i\"; done"
    },
    "Watch the alarm's page. Within a minute or two it goes to **In alarm**: the reason gives the datapoint (8.0) and the threshold (5.0), and the graph shows the datapoint above the red threshold line. **History** records the change and \"Successfully executed action\".",
    {
      "text": "Read the inbox. Each message is SNS's envelope; its `Message` is the alarm's own JSON, with the alarm's name and new state:",
      "code": "aws sqs receive-message --queue-url $INBOX --max-number-of-messages 10 --wait-time-seconds 5 --query 'Messages[].Body' --output text"
    },
    {
      "text": "Empty the orders queue. A minute or two later the alarm is back to **OK**, and the inbox gets the OK notification too:",
      "code": "aws sqs purge-queue --queue-url $ORDERS"
    }
  ],
  "note": "The first notification may be an OK: a new alarm starts in INSUFFICIENT_DATA and goes to OK at its first evaluation, which runs the OK action. The emulator evaluates alarms about every 30 seconds; on AWS, SQS publishes its metrics every minute and an alarm can take a few minutes to change."
}
```

## Logs

- **CloudWatch Logs** stores log events in **log groups**. By default they are kept **forever**; set a retention period to control cost.
- **Logs Insights** queries logs with a query language, for troubleshooting.
- A **metric filter** turns matching log lines (`ERROR`) into a metric you can alarm on.
- A **subscription filter** streams log events in near real time to Lambda, Kinesis Data Streams or Amazon Data Firehose.
- Logs can be exported to S3 for cheap long-term storage.

**Trap:** "alert when the application logs more than 10 errors in 5 minutes" is a metric filter plus an alarm, not a Lambda function that reads log files.

```tryit
{
  "title": "Errors counted from a log group, with an alarm on the count",
  "href": "/cloudwatch/log-groups",
  "steps": [
    {
      "text": "Create a log group and a stream for a web server:",
      "code": "aws logs create-log-group --log-group-name /course/web\naws logs create-log-stream --log-group-name /course/web --log-stream-name web-1"
    },
    "Open **CloudWatch**, then **Log groups** and `/course/web`. Under **Metric filters**, choose **Create metric filter**: name `errors`, pattern `ERROR`, namespace `CourseApp`, metric name `Errors`, value `1`, default value `0`.",
    "Open **Alarms** and choose **Create alarm**: name `course-errors`, namespace `CourseApp`, metric name `Errors`, no dimensions, statistic **Sum**, period **1 min**, condition **Greater than or equal**, threshold `3`, `1` out of the last `1`, missing data **Not breaching**. To be told, pick the topic `course-alerts` from the previous Try it under **Notify on In alarm**.",
    {
      "text": "Write four lines, three of them errors:",
      "code": "NOW=$(($(date +%s)*1000))\naws logs put-log-events --log-group-name /course/web --log-stream-name web-1 --log-events \\\n  \"[{\\\"timestamp\\\":$NOW,\\\"message\\\":\\\"INFO GET /cart 200\\\"},{\\\"timestamp\\\":$NOW,\\\"message\\\":\\\"ERROR GET /pay 500 card declined\\\"},{\\\"timestamp\\\":$NOW,\\\"message\\\":\\\"ERROR GET /pay 500 timeout\\\"},{\\\"timestamp\\\":$NOW,\\\"message\\\":\\\"ERROR GET /pay 500 timeout\\\"}]\""
    },
    "On the log group's page, **Search log group** with the pattern `ERROR`: 3 matching lines. In **Logs Insights**, tick `/course/web`, pick the **Errors** example and run it: the same 3 lines, newest first.",
    "Open the alarm `course-errors`. Within about a minute it is **In alarm**: 3 errors in one minute reached the threshold of 3. With missing data treated as not breaching, it goes back to OK a few minutes after the errors stop."
  ],
  "note": "A metric filter only counts lines written after it exists, on AWS as here: that is why the filter comes before the lines. Its default value of 0 gives the alarm a datapoint in quiet minutes instead of missing data."
}
```

## Dashboards and more

**Dashboards** show metrics and alarms from several Regions and accounts on one page. **Cross-account observability** lets a monitoring account see the metrics, logs and traces of member accounts. **Synthetics** canaries call your endpoints on a schedule, and **Container Insights** and **Lambda Insights** add metrics for those platforms.

## X-Ray and OpenTelemetry

**X-Ray** traces a request through API Gateway, Lambda, containers and databases, and draws a **service map** that shows where latency and errors come from.

- Use it for "which downstream call makes this API slow?" questions. CloudWatch metrics show *that* it is slow; a trace shows *where*.
- The X-Ray SDKs and daemon entered **maintenance mode on 25 February 2026** and reach end of support on **25 February 2027**. AWS now recommends instrumenting with **OpenTelemetry** (the AWS Distro for OpenTelemetry or the CloudWatch agent). The X-Ray service and its traces continue; older material still shows the X-Ray SDK as the way to instrument.

## AWS Health

**AWS Health** reports events that affect your resources: a failing host under your instance, scheduled maintenance, a Regional service issue.

- The **AWS Health Dashboard** in the console is free for every account and shows events for *your* account, unlike the public status page.
- Health events also go to **EventBridge** at no charge, so a rule can notify a team or start an automation, for example move instances before scheduled host maintenance.
- The **Health API** needs a paid support plan: Business Support+, Enterprise Support or Unified Operations (older material says Business or Enterprise).

**Trap:** "be told automatically when AWS schedules maintenance on our instances" is an EventBridge rule on AWS Health events, not a CloudWatch alarm.

## Managed Grafana and Managed Service for Prometheus

| | Amazon Managed Service for Prometheus | Amazon Managed Grafana |
|---|---|---|
| What | Stores metrics in Prometheus format and answers **PromQL** | Hosts **Grafana** dashboards |
| Typical source | Kubernetes (EKS) and containers already instrumented for Prometheus | Prometheus, CloudWatch, X-Ray, OpenSearch and other data sources |
| Run by | AWS: storage replicated across three zones, retention 150 days by default | AWS: workspaces, users from IAM Identity Center or SAML |

Choose them when the team already uses Prometheus and Grafana and wants to stop running them itself.
