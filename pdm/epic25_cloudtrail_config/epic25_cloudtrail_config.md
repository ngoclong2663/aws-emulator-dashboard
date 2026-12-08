# Epic 25: CloudTrail and Config pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-08) |
| **Goal** | A developer or learner can see every API call made to the emulator (who, when, what, and whether it was refused), see their trails and find out why one delivers no files, and see AWS Config's rules and recorded resources and find out why a resource is or isn't compliant, or why a rule has no answer |
| **Depends on** | Epic 1 (S3: the trail and delivery bucket, its policy), Epic 3 (IAM: Config's role, the identity in each event), Epic 13 (EventBridge: rules on "AWS API Call via CloudTrail"), Epic 5 (SQS: the resources Config records), Epic 12 (navigation), Epic 18 (unit 13 of the course) |
| **Background** | The probe below (scratchpad `probe25/`, emulator 1.0.635); new `docs/aws-emulator/cloudtrail.md` and `docs/aws-emulator/config.md` (M0) |

## Why
Unit 13's lesson `audit-config.md` has **no Try it**, and neither service has a page. The exam asks about both: "who deleted this bucket?" (CloudTrail's event history), trails that deliver to S3 with the right bucket policy, management events against data events, EventBridge rules on API calls, and "is every bucket versioned or encrypted?" (Config rules and compliance).

Today's probe shows both are **faithful in the emulator** where it matters, so they pass the rule from epic 12:
- **CloudTrail records every API call**, for every service, with no setup:
  - `LookupEvents` returns them with AWS's event JSON (`userIdentity`, `requestParameters`, `readOnly`, `eventCategory`, `errorCode`).
  - A trail **checks its bucket policy as AWS does**: without it, `InsufficientS3BucketPolicyException` "Incorrect S3 bucket policy is detected for bucket: …". With it, gzipped log files arrive under `AWSLogs/<account>/CloudTrail/<region>/<yyyy>/<mm>/<dd>/` within seconds.
  - Event selectors work: an S3 data event (`PutObject`, `eventCategory: Data`) appeared in the files after selecting the bucket's objects.
  - **EventBridge receives the calls**: a rule on `"detail-type": ["AWS API Call via CloudTrail"]` and `eventName: CreateQueue` delivered the event to an SQS target.
- **AWS Config records and evaluates**:
  - The delivery channel checks its bucket as AWS does (`InsufficientDeliveryPolicyException`), and the recorder won't start without a channel (`NoAvailableDeliveryChannelException`).
  - Managed rules give real answers: `S3_BUCKET_VERSIONING_ENABLED` marked one bucket COMPLIANT and another NON_COMPLIANT; `S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED`, `REQUIRED_TAGS` and `IAM_PASSWORD_POLICY` answered too.
  - Each recorded resource has a configuration history (`ResourceDiscovered`, then `OK` items).

"Who did this?", "why are there no log files?" and "why is this bucket non-compliant?" each have answers spread over several APIs. Pages that put them together are what the CLI can't give.

The probe also found where the emulator differs from AWS, and the pages must say so:
- **Calls by IAM users other than the emulator's own are credited to `user/emulator`**, allowed or refused. Calls under an **assumed role are credited correctly** (`assumed-role/p25-op/ana`). `sourceIPAddress` is empty.
- **Some refused calls aren't recorded**: a refused `s3:CreateBucket` was (with `errorCode: AccessDenied`, but credited to `emulator`); a refused `dynamodb:ListTables` wasn't.
- **`LookupEvents` by `ResourceName` returns nothing**; by event name, user name and read-only it works.
- **Config discovers only S3 buckets and SQS queues** (`GetDiscoveredResourceCounts`): a security group open on port 22 and a DynamoDB table weren't recorded, so `INCOMING_SSH_DISABLED`, `DYNAMODB_PITR_ENABLED`, `ENCRYPTED_VOLUMES` and `RDS_STORAGE_ENCRYPTED` stay `INSUFFICIENT_DATA`. So does `CLOUD_TRAIL_ENABLED`, with a trail logging.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The docs** | **Yes, first** | `cloudtrail.md` and `config.md` with the facts below, the differences from AWS, Terraform (`aws_cloudtrail`, `aws_config_configuration_recorder`, `aws_config_delivery_channel`, `aws_config_config_rule`), and the practical rules |
| **M1: See** | **Yes** | **Event history**: the newest calls, filtered by event name, user, service, read-only or write, errors only, and a time range; each with its time, user (and the emulator's note when it's `emulator`), service, resource and error; an event's page with its JSON and links to the resource and the IAM user or role. **Trails**: status (logging, last delivery and its error), bucket, prefix, event selectors, and the newest delivered files with their records. **Config**: the recorder and delivery channel with their status; **rules** with their compliance; a rule's page with each resource's result; **resources** by type with their compliance and configuration history |
| **M2: Explain** | **Yes** | **Why a trail delivers nothing**: not logging, the bucket missing, or its policy lacking `s3:GetBucketAcl` or `s3:PutObject` for `cloudtrail.amazonaws.com` on `AWSLogs/<account>/*` (checked against the policy, with the statement it needs). **Why a rule says what it says**: NON_COMPLIANT with the setting that failed (versioning off, no encryption, a missing tag); INSUFFICIENT_DATA because the recorder is off, the resource type isn't recorded, or the emulator doesn't discover that type. **Why Config won't record**: no delivery channel, the bucket policy, the role. **An API call's verdict**: for a refused call, the error and the IAM page that explains it (epic 3's access check) |
| **M3: Change state** | **Yes** | **CloudTrail:** create a trail on a bucket with **"Add the policy CloudTrail needs"** (merged into the bucket's policy), start and stop logging, set event selectors (management read/write, S3 data events for a bucket), delete. **Config:** set up the recorder and delivery channel (a role and a bucket, with the bucket policy), start and stop it; add managed rules from the list the emulator evaluates (with their parameters), evaluate again, delete |
| **M4: The course** | **Yes** | Try its in `audit-config.md`, below |
| Activity panels on other services' pages ("who changed this queue?") | **Maybe, later** | Needs `ResourceName` lookups, which return nothing here; event history filtered by name does the job |
| CloudTrail Lake, Insights, organization trails | **No** | Not measured; minor on the exam |
| Custom Lambda rules, remediation, conformance packs, aggregators | **No** | Not measured; managed rules carry the exam's questions |

**M4's Try its:**
1. **Who did it?**
   - Create a queue and delete it with the CLI, then find both calls in **Event history** with who made them and when.
   - Do the same as a role you assume: the history names the role and the session.
   - Create a trail on a bucket without a policy: refused, with the reason. Add the policy CloudTrail needs, then see the log files arrive and read a record.
2. **Is every bucket versioned?**
   - Set up Config, add the `S3_BUCKET_VERSIONING_ENABLED` rule: the course bucket is NON_COMPLIANT, and the page says versioning is off.
   - Turn versioning on, evaluate again: COMPLIANT, and the bucket's configuration history shows the change.

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-08)
| Fact | Design impact |
|---|---|
| `LookupEvents` returns every call (all services, reads and writes) with no trail; the event JSON has `eventName`, `eventSource`, `userIdentity` (`type`, `arn`, `userName`, `accessKeyId`), `requestParameters`, `readOnly`, `eventCategory`, and `errorCode` for failed calls (`NoSuchEntityException`, `NoSuchTagSet`, …) | M1's event history and event page come from it |
| Lookup by `EventName`, `Username` and `ReadOnly` works; by `ResourceName` it returns nothing; a time range with no calls returns 0 | M1 filters by name, user and read-only; resource filtering is done on the page from `resources` and `requestParameters` |
| **Identity**: calls under an assumed role are credited to `assumed-role/<role>/<session>`; calls by other IAM users are credited to `user/emulator`, allowed or refused; `sourceIPAddress` is empty | M1 shows the note on events by `emulator`; the Try it uses a role for "who" |
| Refused calls: a refused `s3:CreateBucket` was recorded with `errorCode: AccessDenied`; a refused `dynamodb:ListTables` wasn't | "Errors only" is a filter, not a promise; the doc says so |
| `CreateTrail` on a bucket without a policy: `InsufficientS3BucketPolicyException` "Incorrect S3 bucket policy is detected for bucket: p25-trail". With `s3:GetBucketAcl` on the bucket and `s3:PutObject` on `AWSLogs/<account>/*` (with `s3:x-amz-acl: bucket-owner-full-control`): created; `StartLogging` works; `GetTrailStatus` shows `IsLogging` and `LatestDeliveryTime` | M2 checks the policy before creating; M3's "Add the policy CloudTrail needs" |
| Gzipped JSON log files (`{"Records": […]}`) arrive within seconds under `AWSLogs/<account>/CloudTrail/<region>/<yyyy>/<mm>/<dd>/` | M1 lists the newest files and reads their records |
| `PutEventSelectors` with S3 object data resources: `PutObject` appeared in the files with `eventCategory: Data`, `managementEvent: false`; it isn't in `LookupEvents` (as on AWS: data events are only in trails) | M1 marks data events; the doc explains where each kind is seen |
| An EventBridge rule on `"source": ["aws.sqs"], "detail-type": ["AWS API Call via CloudTrail"], "detail": {"eventName": ["CreateQueue"]}` delivered the call to an SQS target | The Try it and the doc point to epic 13's pages for it |
| `PutDeliveryChannel` on a bucket without a policy: `InsufficientDeliveryPolicyException` "Insufficient delivery policy to s3 bucket: p25-trail, unable to get s3 bucket acl."; `StartConfigurationRecorder` without a channel: `NoAvailableDeliveryChannelException` "Delivery channel is not available to start configuration recorder." | M2 names them; M3 adds the bucket policy for `config.amazonaws.com` |
| Managed rules: `S3_BUCKET_VERSIONING_ENABLED` (COMPLIANT and NON_COMPLIANT per bucket, and it followed `PutBucketVersioning` after `StartConfigRulesEvaluation`), `S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED` (COMPLIANT), `REQUIRED_TAGS` with `tag1Key` (NON_COMPLIANT), `IAM_PASSWORD_POLICY` (NON_COMPLIANT). `INCOMING_SSH_DISABLED`, `DYNAMODB_PITR_ENABLED`, `ENCRYPTED_VOLUMES`, `RDS_STORAGE_ENCRYPTED`, `CLOUD_TRAIL_ENABLED`, `S3_BUCKET_PUBLIC_READ_PROHIBITED`, `ROOT_ACCOUNT_MFA_ENABLED`: INSUFFICIENT_DATA, with no error in `DescribeConfigRuleEvaluationStatus` | M3 offers the rules that answer here, and marks the others "no answer in the emulator"; M2 explains INSUFFICIENT_DATA |
| Config records only `AWS::S3::Bucket` and `AWS::SQS::Queue` (`GetDiscoveredResourceCounts` with `allSupported`); `GetResourceConfigHistory` gives `ResourceDiscovered`, then `OK` items | M1's resources page lists what's recorded and says which types aren't |
| Found in the build: **the history keeps about the newest 20,000 events**, and **the Config recorder's own reads fill it**: about twice a second it lists buckets, queues and instances and reads every bucket (versioning, encryption, tags) and queue (attributes, tags), 63 calls a second with 8 buckets and 3 queues, credited to `emulator` with an `aws-sdk-rust … os/linux` user agent | M1 marks the emulator's own calls and filters to writes by default; the notices and the course say to stop the recorder |
| Found in the build: the recorder records a resource only when it's **created or changed while it records**; buckets that existed when it started stayed unrecorded | The Config Try it makes its bucket after setting Config up; the notice says so |
| Found in the build: `CreateTrail` with a key prefix needs `s3:PutObject` on `<prefix>/AWSLogs/<account>/*`; the `x-amz-acl` condition isn't required; the policy is checked only when the trail is created or updated | The policy check and "Add the policy" use the prefix |
| Found in the build: `PutConfigurationRecorder` accepts a role that doesn't exist (the channel then fails with "unable to assume role"); a delivery channel on a missing bucket is accepted; `GetDiscoveredResourceCounts` is 0 while the recorder is stopped, while `ListDiscoveredResources` keeps the resources | Settings checks the role's trust and the bucket itself; counts come from `ListDiscoveredResources` |
| Found in the build: **the tagging API returns neither trails nor Config rules** | *Resources by tag* reads trails from CloudTrail (`ListTags`) |
| Not measured: Terraform for both services, multi-region trails, log file validation, CloudWatch Logs delivery of a trail, KMS-encrypted trails, Config aggregators, custom rules | Measure in M0 what M3 or M4 needs (Terraform and log file validation at least) |

## Scope
- **M0:** the two docs, with the facts above, plus Terraform for both services.
- **M1:** event history and an event's page; trails and a trail's page with its files; Config status, rules and a rule's page, resources and a resource's history. Navigation (both under "Management and governance"), home counts (trails, rules), *Resources by tag* links to trails.
- **M2:** the trail, rule, recorder and refused-call explanations.
- **M3:** trails (with the bucket policy), logging, event selectors; Config's recorder and delivery channel (with the bucket policy), managed rules, evaluation.
- **M4:** the two Try its above, run on the emulator with the lesson's own steps.

## User stories
- **CT-1:** See every API call with who made it, when, and whether it was refused; open one and read it.
- **CT-2:** See each trail and its files, and find out why one delivers nothing.
- **CT-3 (M3):** Create a trail with the bucket policy it needs, turn logging on and off, choose its events.
- **CF-1:** See Config's recorder, its rules with their compliance, and each recorded resource with its history.
- **CF-2:** Find out why a resource is non-compliant, or why a rule has no answer.
- **CF-3 (M3):** Set Config up, add managed rules, evaluate them again.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/cloudtrail/events?name=&user=&readOnly=&errors=&start=&end=&next=` | `LookupEvents` (one attribute at a time; the rest filtered on the server), 50 a page |
| GET | `/cloudtrail/events/detail?id=` | `LookupEvents` by `EventId`; links for the user or role and the resource |
| GET | `/cloudtrail/trails` | `DescribeTrails`, `GetTrailStatus` |
| GET | `/cloudtrail/trails/detail?name=` | `GetTrail`, `GetTrailStatus`, `GetEventSelectors`, `ListTags`; the bucket's policy (S3) and the policy check; the newest files (`ListObjectsV2`, `GetObject`, gunzip) |
| PUT, DELETE | `/cloudtrail/trails` (M3) | `CreateTrail`, `UpdateTrail`, `DeleteTrail` |
| POST | `/cloudtrail/trails/logging` (`{ name, on }`), `/cloudtrail/trails/selectors`, `/cloudtrail/bucket-policy` (`{ bucket, service }`, M3) | `StartLogging`, `StopLogging`, `PutEventSelectors`; `GetBucketPolicy`, `PutBucketPolicy` (merges the statements) |
| GET | `/config/status` | `DescribeConfigurationRecorders`, `DescribeConfigurationRecorderStatus`, `DescribeDeliveryChannels`, `GetDiscoveredResourceCounts` |
| GET | `/config/rules`, `/config/rules/detail?name=` | `DescribeConfigRules`, `DescribeComplianceByConfigRule`, `DescribeConfigRuleEvaluationStatus`, `GetComplianceDetailsByConfigRule`; the explanation per resource |
| GET | `/config/resources?type=`, `/config/resources/detail?type=&id=` | `ListDiscoveredResources`, `GetResourceConfigHistory`, `GetComplianceDetailsByResource` |
| PUT | `/config/setup` (`{ roleArn, bucket, prefix, start }`, M3) | `PutConfigurationRecorder` (the existing recorder's name, or `default`), `PutDeliveryChannel`, then `StartConfigurationRecorder` when `start` |
| POST | `/config/recorder/start`, `/config/recorder/stop` (M3) | `StartConfigurationRecorder`, `StopConfigurationRecorder` |
| PUT, DELETE, POST | `/config/rules`, `/config/rules/evaluate` (M3) | `PutConfigRule`, `DeleteConfigRule`, `StartConfigRulesEvaluation` |

New error codes:
- 404: `TRAIL_NOT_FOUND`, `EVENT_NOT_FOUND`, `RULE_NOT_FOUND`, `RECORDER_NOT_FOUND`, `RESOURCE_NOT_FOUND` (a resource Config never recorded), `BUCKET_NOT_FOUND`.
- 409: `TRAIL_EXISTS`.
- 400: `BUCKET_POLICY_MISSING` (with the statements it needs in `details`), `NO_DELIVERY_CHANNEL`. Other refusals come as 400 `AWS_VALIDATION_ERROR` with AWS's message.

**SDKs:**
- Next.js: `@aws-sdk/client-cloudtrail`, `@aws-sdk/client-config-service`.
- Rust: `aws-sdk-cloudtrail`, `aws-sdk-config`. Two new SDK crates: build once with `-j 1`, with the test servers stopped, and add them to the `opt-level = 0` profile list.
- Gunzip of log files: `node:zlib` and `flate2` (Rust).

## Build plan
1. M0 docs, with Terraform measured for both services on the test emulator.
2. M1 and M2 for CloudTrail, then for Config:
   - The Next.js server and routes first, then pages under two new services: "CloudTrail" and "Config" ("Management and governance").
   - Then the Rust API (a background agent, as for epics 19 to 24) and parity steps.
   - Parity compares filters, explanations and record fields, not times, event IDs or file names. The event history changes with every call, parity's own included: compare filtered views of calls the step itself made.
3. M3, then M4's Try its. Each is run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them, one at a time:
   - a trail on a bucket with no policy, with only `GetBucketAcl`, and with the wrong prefix;
   - a trail that's stopped;
   - Config with no delivery channel, with the recorder stopped, and with a bucket without its policy;
   - a bucket without versioning, without a required tag;
   - a rule on a type the emulator doesn't record;
   - a refused call (S3) and its event.
5. Browser tests, design checks, docs and navigation (epic 12's steps). Test on a separate emulator.

## What was built (2026-12-08)
- **M0:** `docs/aws-emulator/cloudtrail.md` and `docs/aws-emulator/config.md`, with Terraform measured for both services (a trail with its bucket and policy; the recorder, delivery channel, recorder status, role and two rules: 11 resources, applied in about 5 seconds, re-planned with no changes). What the build found is in the facts table above.
- **M1–M3:**
  - CloudTrail pages: `/cloudtrail` (event history: filters by name, user or session, service, writes or reads, time range, failed calls only; who made each call, the resource it touched, the result); `/cloudtrail/event?id=` (what happened in one sentence, with checks, the details, request, response and the whole record); `/cloudtrail/trails` (create, with the bucket policy fix in the dialog); `/cloudtrail/trail?name=` (is it delivering, with a check for each statement of the bucket's policy and the fix; the events it records, with S3 data events per bucket; the newest log files and their calls; start and stop logging, edit, delete).
  - Config pages: `/config` (rules with compliance; add a managed rule, evaluate); `/config/rule?name=` (is it compliant, with the resources that break it and why; results; evaluate, edit, delete); `/config/resources` and `/config/resource?type=&id=` (recorded resources, their rule results and configuration history); `/config/settings` (the recorder, role, channel and bucket policy checked; set up in one form, with the policy fix; start and stop recording).
  - Explanations are written by the API: an event's verdict and checks (who, with the emulator's crediting of other IAM users; the result; the kind of event; the missing source IP); a trail's delivery verdict from its status, bucket and policy; a rule's verdict, with a reason per resource read from the resource itself (Config gives none); Config's setup verdict.
  - Every case in step 4 of the build plan gave its result and named its cause, through the pages or the API.
  - Navigation (CloudTrail and AWS Config under Management, after CloudWatch), home counts for trails and Config rules, *Resources by tag* finds trails.
- Not built: CloudTrail Lake, Insights, CloudWatch Logs delivery of a trail, advanced event selectors (shown, not edited), organization trails; Config aggregators, conformance packs, remediation, custom rules, deleting the recorder or channel from the console.
- **M4:** two Try its in unit 13's `audit-config.md`:
  - a session of a role deletes a queue and event history names it; a trail is refused for its bucket policy, fixed from the dialog, and delivers files within seconds;
  - Config is set up (refused for its bucket policy, then fixed), a versioning rule finds a new bucket Noncompliant, and after `PutBucketVersioning` and an evaluation, Compliant, with the bucket's configuration history.

  Both were run on the emulator with the lesson's own steps.
- **Rust:** crates `backend/crates/cloudtrail` and `backend/crates/awsconfig` (not `config`, which clashes with the api crate's own module), trails in the tags crate, parity steps in `scripts/api-parity.py` (`epic25`: 116 steps, 0 mismatches). The browser tests and both Try its pass against the Rust API too.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The docs | – | `cloudtrail.md` and `config.md` hold the facts above and Terraform |
| M1: See | CT-1, CT-2, CF-1 | Calls made with the CLI, Terraform and the console show in the history; trails and their files, rules, compliance and resource histories show |
| M2: Explain | CT-2, CF-2 | Each case in step 4 of the build plan gives its result and names its cause |
| M3: Change state | CT-3, CF-3 | A trail and Config with a rule can be set up from the console, bucket policies included |
| M4: The course | – | Unit 13's `audit-config.md` has the two Try its, run on the emulator |
