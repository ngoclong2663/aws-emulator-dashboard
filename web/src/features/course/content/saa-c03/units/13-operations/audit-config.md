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

```tryit
{
  "title": "Find who deleted a queue, then keep every call in a trail",
  "href": "/cloudtrail",
  "steps": [
    {
      "text": "Make a queue and a role you may assume. Then, as a session of that role named `maria`, delete the queue:",
      "code": "aws sqs create-queue --queue-name course-audit > /dev/null\naws iam create-role --role-name course-auditor --assume-role-policy-document \\\n  '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"AWS\":\"arn:aws:iam::000000000000:root\"},\"Action\":\"sts:AssumeRole\"}]}' > /dev/null\naws iam put-role-policy --role-name course-auditor --policy-name queues \\\n  --policy-document '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"sqs:*\",\"Resource\":\"*\"}]}'\nread -r key _ secret token <<< \"$(aws sts assume-role --role-session-name maria \\\n  --role-arn arn:aws:iam::000000000000:role/course-auditor --query Credentials --output text)\"\nurl=$(aws sqs get-queue-url --queue-name course-audit --query QueueUrl --output text)\nAWS_ACCESS_KEY_ID=$key AWS_SECRET_ACCESS_KEY=$secret AWS_SESSION_TOKEN=$token aws sqs delete-queue --queue-url \"$url\""
    },
    "Open **CloudTrail**. **Event history** lists the newest calls first, with no setup. Enter `DeleteQueue` in **Event name** and press **Search**: the row names the user `course-auditor/maria` and the resource `course-audit`. A call made under an assumed role carries the role and the session name, which is why each person should get their own session name.",
    "Open the event. **What happened** says that `course-auditor/maria` called `DeleteQueue` on the queue `course-audit`, when, and that it succeeded. **Event record** is the JSON a trail would deliver: `userIdentity`, `eventSource`, and `requestParameters` with the queue's URL.",
    "Search for `CreateQueue` instead: you made that call with the CLI's own keys, so it names the emulator's user, `emulator`.",
    {
      "text": "Event history keeps 90 days on AWS (here, about the newest 20,000 calls). To keep calls for longer, a trail delivers them to S3. Make a bucket for it:",
      "code": "aws s3 mb s3://course-audit-logs"
    },
    "Open **Trails** and choose **Create trail**: name it `course-trail`, pick the bucket `course-audit-logs`, keep **Start logging**, and create it. CloudTrail refuses: the bucket's policy doesn't let `cloudtrail.amazonaws.com` write to it. The dialog shows the two statements it needs: one to read the bucket's ACL, and one to put objects under `AWSLogs/000000000000/`.",
    "Press **Add the policy CloudTrail needs**. The console adds the statements to the bucket's policy and creates the trail again, and its page opens. **Is it delivering?** checks the bucket, both statements and logging.",
    {
      "text": "Make a call for the trail to record:",
      "code": "aws sqs create-queue --queue-name course-audit-2 > /dev/null"
    },
    "On the trail's page, press **Refresh**. **Newest log files** lists gzipped JSON files under `AWSLogs/000000000000/CloudTrail/us-east-1/`: the emulator writes them within seconds, where AWS takes about 5 minutes. **Show** on a file lists the calls it holds.",
    "Press **Stop logging**: the trail stays, but records nothing until you start it again. Then delete it with **Delete** at the top of its page. Its files stay in the bucket.",
    {
      "text": "Delete the role, the queue and the bucket:",
      "code": "aws iam delete-role-policy --role-name course-auditor --policy-name queues\naws iam delete-role --role-name course-auditor\naws sqs delete-queue --queue-url $(aws sqs get-queue-url --queue-name course-audit-2 --query QueueUrl --output text)\naws s3 rb s3://course-audit-logs --force"
    }
  ],
  "note": "Event history holds management events only. To find who read or deleted an S3 object, a trail must log **S3 data events** for that bucket (**Edit** under **Events it records**) before the call; they go to the trail's files, never to event history. The emulator also records the calls its own Config recorder makes, for every bucket and queue about twice a second while it records, and they push older calls out of event history."
}
```

## AWS Config

Config takes an inventory of supported resources and records a **configuration item** each time one changes.

- **Configuration history** answers "what did this security group allow last Tuesday?" and links each change to the CloudTrail event that made it.
- **Config rules** check resources against a desired state: **managed rules** written by AWS (`s3-bucket-public-read-prohibited`, `encrypted-volumes`, `restricted-ssh`) or **custom rules** in Lambda or Guard. A rule runs on each change, on a schedule, or both.
- **Remediation** fixes non-compliant resources with a Systems Manager Automation document, by hand or automatically.
- **Conformance packs** bundle rules and remediations, for example for a compliance framework, and deploy them across accounts.
- An **aggregator** collects compliance data from many accounts and Regions into one view.
- Config is charged per configuration item recorded and per rule evaluation, so record only what you need.

**Trap:** Config **detects** and can **remediate**; it doesn't **prevent**. To stop a change before it happens, use an SCP, an IAM policy or a CloudFormation hook. A question that says "ensure no one can create" wants prevention; "identify and report" wants Config.

```tryit
{
  "title": "A Config rule finds a bucket without versioning, then sees the fix",
  "href": "/config",
  "steps": [
    {
      "text": "Make a bucket for Config's snapshots, and a role that Config may assume:",
      "code": "aws s3 mb s3://course-config-logs\naws iam create-role --role-name course-config-role --assume-role-policy-document \\\n  '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"config.amazonaws.com\"},\"Action\":\"sts:AssumeRole\"}]}' > /dev/null\naws iam attach-role-policy --role-name course-config-role \\\n  --policy-arn arn:aws:iam::aws:policy/service-role/AWS_ConfigRole"
    },
    "Open **AWS Config**, then **Settings**. Choose **Set up** (**Edit** if Config is already set up): pick the role `course-config-role` and the bucket `course-config-logs`, keep **Start recording**, and save. Config refuses, as CloudTrail did: the bucket's policy must let `config.amazonaws.com` read its ACL, list it, and write under `AWSLogs/000000000000/Config/`.",
    "Press **Add the policy Config needs**: the setup saves, the checks pass, and the recorder is recording.",
    {
      "text": "Now make the bucket for the rule to check:",
      "code": "aws s3 mb s3://course-config-data"
    },
    "Open **Rules** and choose **Add rule**: keep **S3 bucket versioning enabled**, name it `course-versioning`, and add it. On its page press **Evaluate**, wait a few seconds, and press **Refresh**. **Results** lists the buckets the recorder knows: `course-config-data` is **Noncompliant**, because versioning was never turned on.",
    {
      "text": "Fix the bucket:",
      "code": "aws s3api put-bucket-versioning --bucket course-config-data --versioning-configuration Status=Enabled"
    },
    "Press **Evaluate** again, then **Refresh**: `course-config-data` is **Compliant**. On AWS the rule runs by itself when the bucket changes; here, evaluate after a change to see the result at once.",
    "Open `course-config-data` from **Results**. **Rules** shows `course-versioning` as compliant, and **Configuration history** lists what the recorder saved about the bucket, newest first; **Show** gives the configuration of each item. This is how Config answers \"what did it look like last Tuesday?\".",
    "Back in **Settings**, press **Stop recording**. A running recorder fills event history quickly, and on AWS each configuration item it records is charged.",
    {
      "text": "Delete the rule with **Delete** on its page. Then remove the recorder and its channel (only if you set Config up in this Try it), the role and the buckets:",
      "code": "aws configservice delete-delivery-channel --delivery-channel-name default\naws configservice delete-configuration-recorder --configuration-recorder-name default\naws iam detach-role-policy --role-name course-config-role \\\n  --policy-arn arn:aws:iam::aws:policy/service-role/AWS_ConfigRole\naws iam delete-role --role-name course-config-role\naws s3 rb s3://course-config-data --force\naws s3 rb s3://course-config-logs --force"
    }
  ],
  "note": "The emulator records only S3 buckets and SQS queues, and answers four managed rules: bucket versioning, bucket default encryption, required tags and the IAM password policy. Any other rule stays at **Insufficient data** here, while on AWS it would give an answer. The reasons on the rule's page are read from the resource by the console; Config itself gives none. The emulator's recorder also records a resource only when it's created or changed while it records, which is why the bucket to check comes after the setup; on AWS, starting the recorder also takes stock of the resources that already exist."
}
```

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
