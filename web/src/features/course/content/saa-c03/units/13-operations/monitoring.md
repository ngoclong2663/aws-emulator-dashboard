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

## Logs

- **CloudWatch Logs** stores log events in **log groups**. By default they are kept **forever**; set a retention period to control cost.
- **Logs Insights** queries logs with a query language, for troubleshooting.
- A **metric filter** turns matching log lines (`ERROR`) into a metric you can alarm on.
- A **subscription filter** streams log events in near real time to Lambda, Kinesis Data Streams or Amazon Data Firehose.
- Logs can be exported to S3 for cheap long-term storage.

**Trap:** "alert when the application logs more than 10 errors in 5 minutes" is a metric filter plus an alarm, not a Lambda function that reads log files.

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
