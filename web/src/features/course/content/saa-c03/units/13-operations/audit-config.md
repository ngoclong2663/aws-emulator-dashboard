Two services answer the auditor's questions. **CloudTrail** records **who did what**: every API call, by whom, from where, when. **AWS Config** records **what things looked like**: each resource's configuration over time, and whether it follows your rules. The exam often offers both; read whether the question is about actions or about state.

## CloudTrail

| Feature | What you get |
|---|---|
| **Event history** | The last **90 days** of management events in each Region, free, with no setup. Can't be extended |
| **Trail** | Events delivered to an **S3 bucket** (and optionally CloudWatch Logs and EventBridge), kept as long as you like. A trail created in the console covers **all Regions** |
| **Organization trail** | One trail, created in the management account, that logs every account of the organization |
| **CloudTrail Lake** | A managed store you query with SQL, for long retention and investigations. Closed to new customers since 31 May 2026 (AWS points them to CloudWatch); older questions still offer it |
| **Insights** | Detects unusual API activity, such as a burst of `TerminateInstances` calls. Charged |

- **Management events** (create, change, delete a resource; sign-ins) are logged by default. The first copy of management events in each Region is free.
- **Data events** (S3 object reads and writes, Lambda invocations, DynamoDB item operations) are **not logged by default**: they are high-volume and charged. Turn them on per trail, for chosen resources.
- **Log file integrity validation** adds signed digest files, so you can prove that log files weren't changed or deleted after delivery.
- Protect the bucket: a separate logging account, a bucket policy that only CloudTrail can write to, S3 Object Lock or MFA delete, and KMS encryption.
- Events arrive in S3 typically within about 5 minutes of the call.

**Trap:** "find who deleted an object in S3 last week" fails unless **S3 data events** were being logged then. Event history shows management events only.

**Trap:** "keep a record of all API activity in every account for seven years, tamper-evident" is an **organization trail** to a central S3 bucket with log file validation (and Object Lock), not event history.

## AWS Config

Config takes an inventory of supported resources and records a **configuration item** each time one changes.

- **Configuration history** answers "what did this security group allow last Tuesday?" and links each change to the CloudTrail event that made it.
- **Config rules** check resources against a desired state: **managed rules** written by AWS (`s3-bucket-public-read-prohibited`, `encrypted-volumes`, `restricted-ssh`) or **custom rules** in Lambda or Guard. A rule runs on each change, on a schedule, or both.
- **Remediation** fixes non-compliant resources with a Systems Manager Automation document, by hand or automatically.
- **Conformance packs** bundle rules and remediations, for example for a compliance framework, and deploy them across accounts.
- An **aggregator** collects compliance data from many accounts and Regions into one view.
- Config is charged per configuration item recorded and per rule evaluation, so record only what you need.

**Trap:** Config **detects** and can **remediate**; it doesn't **prevent**. To stop a change before it happens, use an SCP, an IAM policy or a CloudFormation hook. A question that says "ensure no one can create" wants prevention; "identify and report" wants Config.

## Which one?

| The question asks | Choose |
|---|---|
| Who changed the security group? | CloudTrail |
| What did the security group look like before the change? | Config |
| Are all EBS volumes encrypted, and alert when one isn't | Config rule |
| Automatically remove a public-read ACL when it appears | Config rule with automatic remediation |
| Prove that audit logs weren't altered | CloudTrail log file integrity validation |
| React within seconds to a console sign-in by the root user | EventBridge rule on the CloudTrail event |
| Query a year of API activity with SQL | Athena over the trail's S3 bucket (CloudTrail Lake in older questions) |
| Compliance view across 50 accounts | Config aggregator (often set up through Control Tower or Security Hub) |

CloudTrail and Config work together with **EventBridge**: a CloudTrail event or a Config compliance change can start a Lambda function, a Systems Manager Automation or a notification.
