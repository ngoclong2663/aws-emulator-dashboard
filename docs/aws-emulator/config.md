# AWS Config in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Config, in one minute
AWS Config records **what your resources look like over time**, and checks them against **rules**.

- The **configuration recorder** records a **configuration item** each time a resource of a recorded type changes: its settings, tags and relationships. It needs an IAM role (`config.amazonaws.com`, with the `AWS_ConfigRole` managed policy).
- The **delivery channel** sends configuration history and snapshots to an S3 bucket (and optionally an SNS topic). Its bucket policy must let `config.amazonaws.com` read the ACL and write under `AWSLogs/<account>/Config/`. The recorder won't start without a channel.
- A **rule** says how a resource should be: **managed rules** come from AWS (`S3_BUCKET_VERSIONING_ENABLED`, `INCOMING_SSH_DISABLED`, `REQUIRED_TAGS`, …, some with parameters); **custom rules** run your Lambda function. A rule runs when a resource changes, on a schedule, or on demand (`StartConfigRulesEvaluation`).
- Each evaluated resource is **COMPLIANT** or **NON_COMPLIANT**; a rule with nothing to evaluate shows **INSUFFICIENT_DATA**. **Remediation** can fix a non-compliant resource with an SSM Automation document.
- Config answers "what did this look like last Tuesday, and is it allowed?"; CloudTrail answers "who changed it?" ([cloudtrail.md](cloudtrail.md)).

## 2. How the API works
JSON over HTTP (`X-Amz-Target: StarlingDoveService.<Operation>`), service name `config` (CLI: `configservice`; Terraform endpoint: `configservice`).

| Group | Operations |
|---|---|
| Recorder | `PutConfigurationRecorder`, `DescribeConfigurationRecorders`, `DescribeConfigurationRecorderStatus`, `StartConfigurationRecorder`, `StopConfigurationRecorder`, `DeleteConfigurationRecorder` |
| Delivery channel | `PutDeliveryChannel`, `DescribeDeliveryChannels`, `DescribeDeliveryChannelStatus`, `DeleteDeliveryChannel` |
| Rules | `PutConfigRule`, `DescribeConfigRules`, `DeleteConfigRule`, `StartConfigRulesEvaluation`, `DescribeConfigRuleEvaluationStatus` |
| Compliance | `DescribeComplianceByConfigRule`, `GetComplianceDetailsByConfigRule`, `DescribeComplianceByResource`, `GetComplianceDetailsByResource` |
| Resources | `GetDiscoveredResourceCounts`, `ListDiscoveredResources`, `GetResourceConfigHistory`, `BatchGetResourceConfig` |
| Remediation | `PutRemediationConfigurations`, `StartRemediationExecution` |

## 3. What AWS Emulator gives you
- **The recorder and delivery channel check their setup as AWS does.**
- **Managed rules on S3 buckets give real answers**, and follow changes when evaluated again.
- **Recorded resources have a configuration history.**

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_config_configuration_recorder`, `aws_config_delivery_channel`, `aws_config_configuration_recorder_status` and two `aws_config_config_rule`s, with the role and bucket, apply in about a second and re-plan with **no changes** |
| **Delivery channel** | On a bucket without a policy: `InsufficientDeliveryPolicyException` "Insufficient delivery policy to s3 bucket: <bucket>, unable to get s3 bucket acl." With CloudTrail's statements only: "Insufficient delivery policy to s3 bucket: <bucket>, unable to write to bucket, provided s3 key prefix is 'null'." With `s3:GetBucketAcl` and `s3:PutObject` for `config.amazonaws.com`: accepted. **A bucket that doesn't exist is accepted** (AWS refuses it with `NoSuchBucketException`). `DescribeDeliveryChannelStatus` gives next delivery times |
| **Recorder** | `StartConfigurationRecorder` without a channel: `NoAvailableDeliveryChannelException` "Delivery channel is not available to start configuration recorder." Started: `recording: true`, `lastStatus: Success` |
| Recorder role | `PutConfigurationRecorder` **accepts a role that doesn't exist**; `PutDeliveryChannel` then fails with `InsufficientDeliveryPolicyException` "… unable to assume role: arn:aws:iam::…:role/nope." A second recorder: `MaxNumberOfConfigurationRecordersExceededException` (one per region, as on AWS) |
| Rule checks | `PutConfigRule` accepts an unknown `SourceIdentifier` and `REQUIRED_TAGS` without `tag1Key` (AWS refuses both). An unknown rule name: `NoSuchConfigRuleException` "The ConfigRule 'x' provided in the request is invalid. Please check the configRule name." A resource never recorded: `ResourceNotDiscoveredException` "Resource x of resourceType:AWS::S3::Bucket is unknown or has not been discovered" |
| **Recorded types** | **Only `AWS::S3::Bucket` and `AWS::SQS::Queue`** (`GetDiscoveredResourceCounts`, with `allSupported`): a security group, a DynamoDB table and an IAM role weren't recorded |
| Recorder stopped | `GetDiscoveredResourceCounts` says 0 while the recorder is stopped, but `ListDiscoveredResources`, the histories and the rule results stay; starting it again brings the counts back at once |
| **Managed rules** | `S3_BUCKET_VERSIONING_ENABLED`: COMPLIANT and NON_COMPLIANT per bucket, and it followed `PutBucketVersioning` after `StartConfigRulesEvaluation`. `S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED`: COMPLIANT. `REQUIRED_TAGS` (`tag1Key`): per bucket and, scoped to `AWS::SQS::Queue`, per queue (its resource ID is the queue URL). `IAM_PASSWORD_POLICY`: NON_COMPLIANT with no password policy. Results have no annotation |
| Rules with no answer | `INCOMING_SSH_DISABLED` (with a group open on 22), `DYNAMODB_PITR_ENABLED`, `ENCRYPTED_VOLUMES`, `RDS_STORAGE_ENCRYPTED`, `CLOUD_TRAIL_ENABLED` (with a trail logging), `S3_BUCKET_PUBLIC_READ_PROHIBITED`, `S3_BUCKET_PUBLIC_WRITE_PROHIBITED`, `S3_BUCKET_LEVEL_PUBLIC_ACCESS_PROHIBITED`, `S3_BUCKET_LOGGING_ENABLED`, `S3_BUCKET_SSL_REQUESTS_ONLY`, `S3_BUCKET_REPLICATION_ENABLED`, `S3_DEFAULT_ENCRYPTION_KMS`, `S3_LIFECYCLE_POLICY_CHECK`, `SQS_QUEUE_ENCRYPTED`, `IAM_ROOT_ACCESS_KEY_CHECK`, `MULTI_REGION_CLOUD_TRAIL_ENABLED`, `CLOUDTRAIL_S3_DATAEVENTS_ENABLED`, `ROOT_ACCOUNT_MFA_ENABLED`: **INSUFFICIENT_DATA**, with no error in `DescribeConfigRuleEvaluationStatus` |
| Evaluation | `StartConfigRulesEvaluation` takes a few seconds. It ran with the recorder stopped too |
| **History** | `GetResourceConfigHistory` gives a `ResourceDiscovered` item, then `OK` items, each with `configuration` (a bucket's name and creation date), `supplementaryConfiguration` (`BucketVersioningConfiguration`, `ServerSideEncryptionConfiguration`) and `tags` |
| Compliance by resource | `DescribeComplianceByResource` and `GetComplianceDetailsByResource` give each resource's result per rule |
| Tags | Rules take tags (`ListTagsForResource`), but **the tagging API doesn't return rules** |
| **The emulator's own calls** | While recording, the emulator reads every bucket (versioning, encryption, tags) and every queue (attributes, tags), and lists buckets, queues and instances, about twice a second: 63 calls a second with 8 buckets and 3 queues. Those calls fill CloudTrail's event history, which keeps about 20,000 events: about 5 minutes at that rate ([cloudtrail.md](cloudtrail.md)) |
| **What gets recorded** | A bucket or queue is recorded when it is **created or changed while the recorder runs** (a new bucket, or `PutBucketTagging` on an old one, appeared within seconds). Buckets that existed when the recorder started stayed unrecorded for over a minute, although the recorder reads them; AWS takes stock of existing resources when recording starts |

### Differences from AWS
1. **Only S3 buckets and SQS queues are recorded, and only four managed rules answer**: `S3_BUCKET_VERSIONING_ENABLED`, `S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED`, `REQUIRED_TAGS` and `IAM_PASSWORD_POLICY`. The others stay INSUFFICIENT_DATA.
2. Evaluation results carry no annotation saying why.
3. The recorder's polling shows in CloudTrail as the emulator's own calls.
4. Resources that existed before the recorder started aren't recorded until they change.

### Known gaps
- Not measured: custom Lambda rules, remediation, conformance packs, aggregators, delivery of history and snapshot files to S3, SNS notifications, advanced queries.
- Everything is in memory: the recorder, rules and history disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws configservice put-configuration-recorder \
  --configuration-recorder name=default,roleARN=arn:aws:iam::000000000000:role/config-role \
  --recording-group allSupported=true
aws configservice put-delivery-channel --delivery-channel name=default,s3BucketName=audit-logs  # bucket policy for config.amazonaws.com first
aws configservice start-configuration-recorder --configuration-recorder-name default
aws configservice put-config-rule --config-rule '{"ConfigRuleName":"s3-versioning",
  "Source":{"Owner":"AWS","SourceIdentifier":"S3_BUCKET_VERSIONING_ENABLED"},"Scope":{"ComplianceResourceTypes":["AWS::S3::Bucket"]}}'
aws configservice start-config-rules-evaluation --config-rule-names s3-versioning
aws configservice get-compliance-details-by-config-rule --config-rule-name s3-versioning \
  --query 'EvaluationResults[].[EvaluationResultIdentifier.EvaluationResultQualifier.ResourceId,ComplianceType]' --output table
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_config_configuration_recorder" "main" {
  name     = "default"
  role_arn = aws_iam_role.config.arn # trusts config.amazonaws.com, with AWS_ConfigRole
  recording_group { all_supported = true }
}
resource "aws_config_delivery_channel" "main" {
  name           = "default"
  s3_bucket_name = aws_s3_bucket.logs.id
  depends_on     = [aws_config_configuration_recorder.main, aws_s3_bucket_policy.logs]
}
resource "aws_config_configuration_recorder_status" "main" {
  name       = aws_config_configuration_recorder.main.name
  is_enabled = true
  depends_on = [aws_config_delivery_channel.main]
}
resource "aws_config_config_rule" "versioning" {
  name = "tf25-s3-versioning"
  source {
    owner             = "AWS"
    source_identifier = "S3_BUCKET_VERSIONING_ENABLED"
  }
  scope { compliance_resource_types = ["AWS::S3::Bucket"] }
  depends_on = [aws_config_configuration_recorder_status.main]
}
```
Add `configservice` (and `iam`, `s3`, `sts`) to the provider's `endpoints`.

## 5. In the console
- **AWS Config** (epic 25), with a notice on every page saying what the emulator records and answers, and a warning when the recorder is stopped or not set up:
  - **Rules** (`/config`): each rule's compliance (with how many resources break it), its managed rule (marked when the emulator gives it no answer), last evaluation and identifier; **Add rule** and **Evaluate all**. The dialog offers 13 managed rules, the four that answer first; each shows what it checks, takes its parameters (`REQUIRED_TAGS`: up to two keys with values) and, for `REQUIRED_TAGS`, whether it checks buckets, queues or both.
  - **A rule's page** (`/config/rule?name=`): **Is it compliant?**, a verdict naming the resources that break it and why, with checks for the emulator (whether it answers this rule), the resource types recorded, the recorder, the last evaluation and the results. **Results**: one row per resource, noncompliant first, with the reason read from the resource ("Versioning was never turned on.", "No tag owner."), since Config gives none. Details, tags, Evaluate, Edit and Delete.
  - **Resources** (`/config/resources`): the recorded buckets and queues, filtered by type, with their compliance and a link to their service page. **A resource's page** (`/config/resource?type=&id=`): every rule's result for it, and its **configuration history**, newest first, with the configuration of each item.
  - **Settings** (`/config/settings`): a verdict and checks for the recorder, its role (and whether it trusts `config.amazonaws.com`), the delivery channel, its bucket and its bucket policy, recording, the last error, and what the emulator records. **Set up** (or Edit) picks the role, the bucket and a prefix in one form (`PUT /config/setup`: the recorder, then the channel, then start); a refused bucket policy shows the statements Config needs and a button that adds them. Start or Stop recording; the recorder, the channel, and the count of recorded resources by type.
  - Home counts Config rules.
  - **Course:** unit 13's audit lesson has a Try it: set Config up (refused for the bucket policy, then fixed), make a bucket, add the versioning rule: Noncompliant; turn versioning on, evaluate: Compliant, with the bucket's configuration history.

## 6. Practical rules
1. Use the emulator to check rules on S3 buckets (versioning, encryption, tags) and your Config setup (role, channel, bucket policy).
2. Test rules on other resource types on AWS: the emulator records only buckets and queues.
3. Start the recorder before you create the resources it should know, or change them after it starts.
4. Stop the recorder when you don't need it: its polling pushes everything else out of CloudTrail's event history in minutes.
5. Evaluate again after a change (`StartConfigRulesEvaluation`) rather than waiting.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [AWS Config developer guide](https://docs.aws.amazon.com/config/latest/developerguide/WhatIsConfig.html), [managed rules](https://docs.aws.amazon.com/config/latest/developerguide/managed-rules-by-aws-config.html), [bucket policy for the delivery channel](https://docs.aws.amazon.com/config/latest/developerguide/s3-bucket-policy.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
