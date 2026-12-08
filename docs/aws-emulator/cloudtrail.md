# AWS CloudTrail in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. CloudTrail, in one minute
CloudTrail records **API calls**: who made each one, when, from where, with what parameters, and whether it was refused.

- **Event history** keeps the last 90 days of **management events** (calls that create, change, delete or read a resource's configuration), for free, with no setup. You search it by event name, user, resource, service or read-only.
- A **trail** delivers events as **log files** (gzipped JSON) to an S3 bucket, and optionally to CloudWatch Logs, for as long as you keep them. The bucket's policy must let `cloudtrail.amazonaws.com` read its ACL and write under `AWSLogs/<account>/`.
- **Data events** (S3 object reads and writes, Lambda invocations, …) are high-volume and off by default. A trail records them only when its **event selectors** ask for them, and they never appear in event history.
- **Log file validation** adds hourly signed **digest files**, so you can prove the logs weren't changed.
- **EventBridge** receives every management call as an `AWS API Call via CloudTrail` event: the usual way to react to one (alert when someone opens port 22).

## 2. How the API works
JSON over HTTP (`X-Amz-Target: com.amazonaws.cloudtrail.v20131101.CloudTrail_20131101.<Operation>`), service name `cloudtrail`.

| Group | Operations |
|---|---|
| Event history | `LookupEvents` (one lookup attribute: `EventId`, `EventName`, `ReadOnly`, `Username`, `ResourceType`, `ResourceName`, `EventSource`, `AccessKeyId`; a time range; 50 a page) |
| Trails | `CreateTrail`, `DescribeTrails`, `GetTrail`, `UpdateTrail`, `DeleteTrail`, `GetTrailStatus`, `StartLogging`, `StopLogging` |
| Event selectors | `PutEventSelectors`, `GetEventSelectors` (basic or advanced) |
| Tags | `AddTags`, `RemoveTags`, `ListTags` |

## 3. What AWS Emulator gives you
- **Every API call is in event history**, for every service, with AWS's event JSON.
- **Trails deliver real log files** to S3, and check the bucket policy when they are created.
- **EventBridge rules on API calls fire.**

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_cloudtrail` (multi-region, log file validation, an S3 data event selector) with its bucket and policy applies in about a second and re-plans with **no changes** |
| **Event history** | Every call (all services, reads and writes) is returned by `LookupEvents` with no trail. The event JSON has `eventVersion` 1.09, `eventName`, `eventSource`, `userIdentity` (`type`, `arn`, `principalId`, `accessKeyId`, `userName`), `requestParameters`, `readOnly`, `eventCategory` (`Management`), `userAgent`, and `errorCode` for failed calls (`NoSuchEntityException`, `NoSuchTagSet`, …) |
| **How much it keeps** | **About the newest 20,000 events** (19,550 to 19,570 in four counts), oldest dropped first. With Config's recorder running (below), that is **about 9 minutes** of history: earlier writes were gone. AWS keeps 90 days |
| Lookups | By `EventName`, `Username`, `ReadOnly`, `EventSource` and `EventId`: work. **By `ResourceName`: nothing**, even for a bucket with many calls. Two attributes at once, or `--max-results 51`, aren't refused (AWS refuses both). A time range with no calls returns nothing |
| **Who** | Calls under an **assumed role** are credited correctly (`AssumedRole`, `arn:aws:sts::…:assumed-role/p25-op/ana`). **Calls by any other IAM user are credited to `user/emulator`**, allowed or refused. `sourceIPAddress` is empty |
| Refused calls | A refused `s3:CreateBucket` was recorded, with `errorCode: AccessDenied` (credited to `emulator`); a refused `dynamodb:ListTables` wasn't recorded |
| **The emulator's own calls** | While AWS Config's recorder runs ([config.md](config.md)), the emulator itself, about twice a second, calls `ListBuckets`, `ListQueues` and `DescribeInstances`, then `GetBucketVersioning`, `GetBucketEncryption` and `GetBucketTagging` for **every** bucket and `GetQueueAttributes` and `ListQueueTags` for every queue, credited to `emulator` with an `aws-sdk-rust … os/linux` user agent. That is about 2 × (3 + 3 per bucket + 2 per queue) calls a second: 63 a second with 8 buckets and 3 queues. **They fill event history**, and stop when the recorder stops. With the history's limit of about 20,000 events, they push everything else out in about 5 minutes at that rate |
| **Bucket policy** | `CreateTrail` checks it: none, only `s3:GetBucketAcl`, or `s3:PutObject` on another prefix give `InsufficientS3BucketPolicyException` "Incorrect S3 bucket policy is detected for bucket: <bucket>". With a key prefix, `PutObject` must cover `<prefix>/AWSLogs/<account>/*`. The `s3:x-amz-acl` condition isn't required. A missing bucket: `S3BucketDoesNotExistException` "S3 bucket <bucket> does not exist!" |
| Logging | A new trail isn't logging until `StartLogging` (as on AWS; Terraform starts it). `GetTrailStatus` gives `IsLogging`, `LatestDeliveryTime`, `LatestDeliveryAttemptTime`, `StopLoggingTime` |
| **Log files** | Gzipped `{"Records": […]}` under `AWSLogs/<account>/CloudTrail/<region>/<yyyy>/<mm>/<dd>/<account>_CloudTrail_<region>_<yyyymmddThhmmZ>_<id>.json.gz`, **within seconds**, a few records each. A busy trail writes many files: 199 in a few minutes (the bucket limit is 1,000 objects, [s3.md](s3.md)) |
| Delivery after a policy change | **Not checked again**: deleting the bucket policy after creation didn't stop delivery or set `LatestDeliveryError` (AWS stops delivering and reports the error) |
| **Data events** | With an S3 object data selector, `PutObject` appeared in the files (`eventCategory: Data`, `managementEvent: false`), not in event history (as on AWS) |
| Log file validation | Accepted, but **no digest files are delivered** (`LatestDigestDeliveryTime` stays empty) |
| Tags | Trails take tags (`ListTags`), but **the tagging API doesn't return trails** |
| **EventBridge** | A rule on `"source": ["aws.sqs"], "detail-type": ["AWS API Call via CloudTrail"], "detail": {"eventName": ["CreateQueue"]}` delivered the call to its SQS target |

### Differences from AWS
1. **Calls by IAM users other than the emulator's own are credited to `user/emulator`.** Use an assumed role when "who did it" matters.
2. **`LookupEvents` by `ResourceName` returns nothing.** Search by event name or user and read the events' resources.
3. **Event history keeps only about the newest 20,000 events**, and the emulator's own Config calls fill it in minutes while the recorder runs. Filter on writes (`ReadOnly=false`), stop the recorder when you don't need it, and use a trail for anything you want to keep.
4. **The bucket policy is checked only when the trail is created**, and digest files aren't delivered.
5. Some refused calls aren't recorded, and `sourceIPAddress` is empty.

### Known gaps
- Not measured: CloudWatch Logs delivery, KMS-encrypted trails, advanced event selectors, Insights, CloudTrail Lake, organization trails, Lambda data events, whether the 20,000-event limit is exact.
- A trail on a busy emulator can fill its bucket's 1,000 objects: stop logging when you are done.
- Everything is in memory: trails and event history disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=DeleteBucket \
  --query 'Events[].[EventTime,Username,EventName]' --output table
aws cloudtrail lookup-events --lookup-attributes AttributeKey=ReadOnly,AttributeValue=false --max-results 20

aws s3api create-bucket --bucket audit-logs
aws s3api put-bucket-policy --bucket audit-logs --policy '{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Principal":{"Service":"cloudtrail.amazonaws.com"},"Action":"s3:GetBucketAcl","Resource":"arn:aws:s3:::audit-logs"},
 {"Effect":"Allow","Principal":{"Service":"cloudtrail.amazonaws.com"},"Action":"s3:PutObject","Resource":"arn:aws:s3:::audit-logs/AWSLogs/000000000000/*"}]}'
aws cloudtrail create-trail --name audit --s3-bucket-name audit-logs
aws cloudtrail start-logging --name audit
aws s3 ls s3://audit-logs --recursive
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_cloudtrail" "main" {
  name                          = "tf25-trail"
  s3_bucket_name                = aws_s3_bucket.logs.id
  is_multi_region_trail         = true
  enable_log_file_validation    = true
  event_selector {
    read_write_type           = "WriteOnly"
    include_management_events = true
    data_resource {
      type   = "AWS::S3::Object"
      values = ["${aws_s3_bucket.data.arn}/"]
    }
  }
  depends_on = [aws_s3_bucket_policy.logs] # GetBucketAcl on the bucket, PutObject on AWSLogs/<account>/*
}
```
Add `cloudtrail` (and `s3`, `sts`) to the provider's `endpoints`.

## 5. In the console
- **CloudTrail** (epic 25): `/cloudtrail` is **event history**: the newest calls first, 50 at a time, with **Newer events** and **Older events**.
  - Filters: event name, user or role session, service, writes or reads (writes by default), a time range, and **Only failed or refused calls**. `LookupEvents` takes one attribute at a time, so the console sends the most selective one and applies the rest itself, reading at most 500 events per page.
  - Each row gives the time, the event, who made it (calls by the emulator itself, such as Config's recorder, are marked), the service, the resource it touched (worked out from the request and response, since the emulator's `Resources` list is mostly empty) with a link to its page, and the result.
  - **An event's page** (`/cloudtrail/event?id=`): **What happened** in one sentence ("course-auditor/maria called DeleteQueue on queue course-audit at … UTC: it succeeded"), checks for who, the result, the kind of event and where it came from; the details (with a link to the role or user), the error, the request parameters, the response elements and the whole event record.
  - **Trails** (`/cloudtrail/trails`): each trail's status, bucket and prefix, regions, last delivery and ARN; **Create trail** (name, bucket, prefix, all regions, log file validation, start logging). When CloudTrail refuses the bucket's policy, the dialog shows the statements it needs and **Add the policy CloudTrail needs** adds them, keeping the policy's other statements, then creates the trail again.
  - **A trail's page** (`/cloudtrail/trail?name=`): **Is it delivering?**, a verdict with checks for the bucket, each statement of its policy, logging, the last delivery, validation (no digest files here) and how full the bucket is (1,000 objects); the same policy fix when a statement is missing. **Events it records** (reads and writes, management events, S3 data events per bucket) with Edit. **Newest log files**: the five newest files with the calls each holds. Details with the bucket's policy, tags, Start or Stop logging, Edit and Delete.
  - Home counts trails; *Resources by tag* finds trails and links to their page.
  - **Course:** unit 13's audit lesson has a Try it: a session of a role deletes a queue and event history names it; a trail is refused for its bucket policy, fixed from the dialog, and delivers files within seconds.

## 6. Practical rules
1. Use the emulator to check that your trail's bucket policy is right, what a call's event looks like, and which EventBridge rules match an API call.
2. Look for changes with `ReadOnly=false`, soon after you make them: the history keeps about 20,000 events, and reads (the emulator's own included) push writes out. A trail keeps them in S3.
3. Make the calls you want attributed under an assumed role: other IAM users show as `emulator` here.
4. Stop logging, or delete the trail, when you're done: its files count against the bucket's 1,000 objects.
5. Test digest files and delivery failures on AWS.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [CloudTrail user guide](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-user-guide.html), [bucket policy for CloudTrail](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/create-s3-bucket-policy-for-cloudtrail.html), [CloudTrail record contents](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-event-reference-record-contents.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
