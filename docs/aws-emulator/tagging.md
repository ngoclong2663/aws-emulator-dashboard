# Resource Groups Tagging API in AWS Emulator

> Measured on 2026-12-02 with **AWS Emulator 1.0.635**, the tf-demo stack applied with `default_tags`; Auto Scaling, NAT gateways, SNS, CloudFront, Route 53, API Gateway, EFS, Kinesis and KMS on 2026-12-04, with two probe stacks applied with `default_tags`, then design stacks with every new kind.

## What it is
A **tag** is a key and a value on a resource, such as `Project = tf-demo`. Each service tags its own resources (`TagResource`, `ListTagsForResource`, …). The **Resource Groups Tagging API** answers across services: "which resources have this tag?" The AWS console's Tag Editor is built on it, and so is the Emulator Console's **Resources by tag** page.

```bash
aws resourcegroupstaggingapi get-resources --tag-filters Key=Project,Values=tf-demo
aws resourcegroupstaggingapi get-tag-keys
aws resourcegroupstaggingapi get-tag-values --key Project
```

## What the emulator does
| | |
|---|---|
| `GetResources`, `GetTagKeys`, `GetTagValues` | Answer, with tag filters and pages |
| Found | VPCs, subnets, security groups, route tables, internet gateways, NAT gateways, Elastic IPs, EC2 instances (an Auto Scaling group's too, with their `aws:autoscaling:groupName` tag), volumes and launch templates, load balancers, listeners, listener rules, target groups, S3 buckets, SQS queues, SNS topics, DynamoDB tables, Lambda functions and event source mappings, EventBridge buses and rules, SSM parameters, Secrets Manager secrets, KMS keys (destroyed ones too, below), Step Functions state machines (2026-12-08) |
| **Not found, though tagged** | **RDS instances, ElastiCache replication groups, IAM roles.** Their own services return the tags (`DescribeDBInstances`, `elasticache list-tags-for-resource`, `iam list-role-tags`). `--resource-type-filters rds:db` returns nothing too |
| **Not found, though tagged** (2026-12-04) | **Auto Scaling groups, CloudFront distributions, Route 53 hosted zones, API Gateway HTTP APIs, EFS file systems, Kinesis streams.** Their own services return the tags: `cloudfront list-tags-for-resource`, `route53 list-tags-for-resource`, `efs list-tags-for-resource` (and `DescribeFileSystems`), `kinesis list-tags-for-stream` and `kinesis list-tags-for-resource` (measured; `--resource-type-filters elasticfilesystem:file-system kinesis:stream` returns nothing too); a group's tags come with `DescribeAutoScalingGroups` and an API's with `GetApis` (measured too: stacks applied from designs with both read back whole through them) |
| **Not found, though tagged** (2026-12-08) | **Cognito user pools and identity pools.** `cognito-idp list-tags-for-resource` returns a pool's tags, and `DescribeIdentityPool` an identity pool's (`IdentityPoolTags`); `--resource-type-filters cognito-idp:userpool cognito-identity:identitypool` returns nothing |
| Deleted NAT gateways | Still returned, with their tags, while EC2 lists them as `deleting` or `deleted` (for a while; AWS shows them for about an hour too) |
| Destroyed KMS keys | Still returned, with their tags, while KMS lists them as `PendingDeletion` (a design's key waits 7 days before it is deleted) |
| Not found | DB and cache subnet groups, rule targets, policies, permissions, attachments, schedules, KMS aliases, EFS mount targets: either not taggable, or not indexed |
| Untagged resources | Never returned, as on AWS |
| A new DynamoDB table | Returned a few seconds after `CreateTable` (its tags are there at once: `ListTagsOfResource`) |

Of tf-demo's 49 Terraform resources, the tagging API returns 32; with RDS, ElastiCache and IAM read from their own services, the console finds 36. The rest can't carry tags. Of the 2026-12-04 probe stack's 37 Terraform resources, the tagging API returned 18 (two of them the Auto Scaling group's instances, which aren't Terraform resources). Of the second probe's 27 (EFS, Kinesis, KMS and the data stores a key encrypts), it returned 15, one of them an instance's root volume: not the file system, the two streams or the database.

## In the console
**Resources by tag** (`/resources?key=Project&value=tf-demo`): pick a tag key and a value (or all values), and see every resource with it, with its service, type, ID, VPC and other tags, and a link to its page. Both APIs (`GET /api/v1/tags`, `GET /api/v1/tags/resources?key=&value=`) read the tagging API, then add RDS instances and clusters, ElastiCache replication groups, standalone clusters and serverless caches, IAM roles, Auto Scaling groups (`DescribeAutoScalingGroups`; the ID is the group's name), CloudFront distributions (`ListDistributions`, `ListTagsForResource`; the distribution ID), Route 53 hosted zones (`ListHostedZones`, `ListTagsForResources` 10 zones at a time; the ID without `/hostedzone/`) and API Gateway HTTP APIs (`GetApis`; the API ID). EFS file systems (`DescribeFileSystems`, with their tags; the `fs-…` ID, and the VPC of their first mount target from `DescribeMountTargets`) and Kinesis streams (`ListStreams`, then `ListTagsForStream` page by page; the stream's name), Cognito user pools (`ListUserPools`, then `DescribeUserPool` for each pool's `UserPoolTags`; the pool ID) and identity pools (`ListIdentityPools`, `DescribeIdentityPool`; the identity pool ID) are read from their services too. NAT gateways that EC2 lists as `deleting` or `deleted` are dropped, and so are KMS keys that `DescribeKey` says are `PendingDeletion` or `PendingReplicaDeletion`: they are gone, and cost nothing. Keys that start with `aws:` are set by AWS and left out of the picker.

### The diagram
The **Diagram** tab (`&view=diagram`) draws the same resources with their links, which both APIs read from each service (`GET /api/v1/tags/diagram?key=&value=`):

| Line | Read from |
|---|---|
| Load balancer → its targets, labelled with the listener (`HTTP :80`) | `DescribeListeners`, `DescribeRules` (forward actions), `DescribeTargetHealth` |
| Event bus → rule → its targets | The rule's ARN (`rule/<bus>/<name>`), `ListTargetsByRule` |
| Queue or stream → function (`triggers`) | `ListEventSourceMappings` |
| One resource → another (`TCP 5432`; `TCP 2049` to a file system) | A security group rule that lets the first one's group in to the second one's (`DescribeSecurityGroups`), with each resource's groups from `DescribeInstances`, `DescribeLoadBalancers`, `DescribeDBInstances`, `DescribeCacheClusters`, `ListFunctions`, `DescribeMountTargetSecurityGroups` |
| Public or private subnet | The subnet's route table (or its VPC's main table) has a route to an `igw-` |
| Auto Scaling group → its instances (`launches`); its target groups → the group, so a load balancer draws a line to it | `DescribeAutoScalingGroups` (`Instances`, `TargetGroupARNs`, `VPCZoneIdentifier`); its security groups from its launch template (`DescribeLaunchTemplateVersions`) |
| NAT gateway in its subnet | `DescribeNatGateways` |
| Topic → queue or function (`subscribes`) | `ListSubscriptionsByTopic` |
| Distribution → bucket or load balancer (`origin`, or `origin /path/*` for a cache behaviour) | `ListDistributions`: an origin's domain names a bucket (`<bucket>.s3[.<region>].amazonaws.com`) or a load balancer's DNS name |
| Hosted zone → distribution or load balancer (`alias`, `alias, primary`, `alias, secondary`, `alias, weighted`) | `ListResourceRecordSets`: alias records, matched by DNS name |
| HTTP API → function (`invokes`, or `invokes /path`) | `GetRoutes`, `GetIntegrations` (the integration's function ARN) |
| File system in its mount targets' subnets, with their security groups | `DescribeMountTargets`, `DescribeMountTargetSecurityGroups` |
| Bucket, queue, table, secret, database, file system or stream → key (`encrypts with`; link kind `encryption`) | Each service's encryption settings: `GetBucketEncryption` (an `aws:kms` rule's `KMSMasterKeyID`; no configuration, no line), `GetQueueAttributes` (`KmsMasterKeyId`), `DescribeTable` (`SSEDescription.KMSMasterKeyArn`), `ListSecrets` (`KmsKeyId`), `DescribeDBInstances` and `DescribeDBClusters` (`KmsKeyId` when `StorageEncrypted`), `DescribeFileSystems` (`KmsKeyId`), `DescribeStreamSummary` (`KeyId` when `EncryptionType` is `KMS`). An alias name or ARN is resolved with `ListAliases`, an ARN gives its key ID. Read only when the stack has a tagged key |

Measured on tf-demo: every one of these answers in the emulator, and the diagram shows all 8 of tf-demo's links. The calls behind the lines added on 2026-12-04 answered on the probe stack, directly or through Terraform's refresh ([autoscaling.md](autoscaling.md), [sns.md](sns.md), [cloudfront.md](cloudfront.md), [route53.md](route53.md), [apigateway.md](apigateway.md)); that probe didn't open the console. The file system, stream and key lines were read from two design stacks ([efs.md](efs.md), [kinesis.md](kinesis.md), [kms.md](kms.md)), whose readback gave back every Terraform block. **Download .drawio** saves the same picture for draw.io (diagrams.net) with AWS's architecture icons, made to the rules of the `aws-architecture-diagram` skill (AWS's `deploy-on-aws` plugin in the Claude plugin marketplace); its validator passes on the file.

### Open as a design
With a key and one value chosen, **Open as a design** (`/designer/from-tag?key=&value=`) reads the tagged stack back as an Architecture designer design ([epic 17](../../pdm/epic17_architecture_designer/epic17_architecture_designer.md)). Both APIs answer `GET /api/v1/tags/design?key=&value=`: the diagram's nodes and links, each node with a `fact` (what the designer needs, or null):

| Kind | Fact | Read from |
|---|---|---|
| Instance | Type, state, public IPv4, root volume size and type, the role of its instance profile (none when the profile is gone: a destroyed stack's terminated instances still name theirs for a while) | `DescribeInstances`, `DescribeVolumes`, `GetInstanceProfile` |
| Load balancer | Type, scheme, DNS name, listener ports | `DescribeLoadBalancers`, `DescribeListeners` |
| Target group | Target type, port, the lowest priority of the listener rules that forward to it (null: only a default action) | `DescribeTargetGroups`, `DescribeListeners`, `DescribeRules` |
| Database, cache | Engine, class or node type, storage or nodes, Multi-AZ, endpoint address | `DescribeDBInstances`, `DescribeReplicationGroups` |
| Bucket, table | Versioning; keys, billing mode, capacity | `GetBucketVersioning`, `DescribeTable` |
| Queue | FIFO, URL, dead-letter queue | `GetQueueUrl`, `GetQueueAttributes` (`RedrivePolicy`) |
| Function | Runtime, memory, in a VPC, role | `ListFunctions` |
| Rule, parameter, secret | Event pattern; path, type, value (not for a SecureString); name | `DescribeRule`, `GetParameters`, `ListSecrets` |
| Role | The Allow statements of its inline policies | `ListRolePolicies`, `GetRolePolicy` |
| Instance (more) | The Auto Scaling group that launched it (its `aws:autoscaling:groupName` tag), or none | `DescribeInstances` |
| Auto Scaling group | Instance type, volume size and type, the role of its instance profile (from its launch template); minimum, maximum, desired; the target of an `ASGAverageCPUUtilization` target tracking policy, or none | `DescribeAutoScalingGroups`, `DescribeLaunchTemplateVersions`, `DescribePolicies`, `GetInstanceProfile` |
| Topic | FIFO | `GetTopicAttributes` |
| NAT gateway | Nothing: how many are tagged says one or one in each zone | – |
| Distribution | Price class, domain name | `ListDistributions` |
| Hosted zone | Domain; its alias `A` records (name, failover role, weight) | `GetHostedZone`, `ListResourceRecordSets` |
| HTTP API | Endpoint; the throttling rate and burst of its `$default` stage (none without it) | `GetApi`, `GetStage` |
| EFS file system | Throughput mode (as EFS gives it); the days of its move to Infrequent Access (`AFTER_30_DAYS` → 30), or none | `DescribeFileSystems`, `DescribeLifecycleConfiguration` |
| Kinesis stream | Mode (`on-demand` or `provisioned`), open shards (an on-demand stream reports 4 in the emulator), retention hours | `DescribeStreamSummary` |
| KMS key | Rotation on or off (the key it encrypts comes from the `encryption` link) | `GetKeyRotationStatus` |

The browser turns that into a design (`features/designer/model/from-tag.ts`):

- **Folded in:** what a design's Terraform makes around its components: VPC, subnets, internet gateway, route tables, security groups, volumes, target groups, listeners and their rules (a fixed-response rule too, which a design doesn't make: tf-demo's `/status`), event source mappings, dead-letter queues, rules from a bus to a queue or function, the roles of instances, groups and functions (their KMS statements, which the key's connections write again), launch templates, the instances of a tagged Auto Scaling group, and NAT gateways' Elastic IPs. All tagged NAT gateways make one component ("one in each zone" when there are two or more).
- **Connections:** listener and target links (balancer → instance, Auto Scaling group or function), triggers (queue or stream → function), bus rules (bus → queue or function), subscriptions (topic → queue or function), origins (distribution → bucket or balancer, the default first), aliases (zone → distribution or balancer, the primary first), integrations (API → function, the `$default` route first), security group rules (instance, group or function → database or cache; instance or group → file system, `mounts`), encryption links (bucket, queue, table, secret, database, file system or stream → key; a dead-letter queue's is folded into its queue), and each role's statements (instance, group or function → the queue it may send to, the topic it may publish to, the stream it may put records to, the table, bucket, bus, parameter or secret it may use). Only sending makes a connection to a queue, and only `kinesis:PutRecord`, `PutRecords` or `kinesis:*` to a stream: reading what triggers a function is the trigger. A parameter whose value is another component's address (a topic's ARN, a distribution's domain name, an API's URL, a file system's ID, a stream's name and a key's ARN included) refers to it.
- **Left out, with the reason:** what a design can't hold: other load balancer types, engines other than PostgreSQL and MySQL, parameters under `/aws` or `/ssm`, roles no instance or function uses, schedules and other kinds, terminated instances (EC2 lists them for a while), and anything past 30 components.
- **Notes:** what had to change: an instance type, class or runtime the designer doesn't list, several listener ports, a rule pattern that matches on more than `source`, a SecureString whose value isn't read, a price class the designer doesn't list (it becomes `PriceClass_All`), a zone with alias records for several names (the first is kept), an API whose `$default` stage sets no throttling (100 a second, burst 50), more than two NAT gateways, an EFS throughput other than elastic or bursting (it becomes bursting), a move to Infrequent Access after other than 7, 30 or 90 days (the closest), more than 10 provisioned shards.
- Components keep the resources' names; a parameter's, a distribution's, a zone's, an API's, a file system's and a key's come from their `Name` tag, which a design's Terraform sets (a key's alias isn't read). A topic's loses `.fifo`, and a NAT gateway's its `-a` or `-b`.

### The cost
The **Cost** tab (`&view=cost`) estimates what the tagged resources would cost a month on AWS (`GET /api/v1/tags/cost?key=&value=`). What each resource is comes from the emulator; its price comes from **AWS's own prices** (the Price List API with your credentials, or AWS's public price files saved in `prices/` without them), never from the emulator's sample (below).

| Resource | Monthly charge | Read from |
|---|---|---|
| Instance (running) | Instance hours (type, Linux or Windows, shared or dedicated), its public IPv4 address unless it's an Elastic IP | `DescribeInstances`, `DescribeAddresses` |
| Volume | GB-months of its type | `DescribeVolumes` |
| Load balancer | Hours; public IPv4 addresses, one per zone when internet-facing. LCUs per use | `DescribeLoadBalancers` |
| DB instance | Hours (class, engine, Single-AZ or Multi-AZ), storage GB-months | `DescribeDBInstances` |
| Cache | Node-hours (node type, engine, nodes) | `DescribeReplicationGroups`, `DescribeCacheClusters` |
| Bucket, table | Storage stored (S3 Standard; DynamoDB). Provisioned tables: capacity unit-hours; on-demand: request units per use | `ListObjectsV2`, `DescribeTable` |
| NAT gateway, Elastic IP, secret | Hours (and data processed per GB, per use), IPv4 hours, the secret's month | The ARN |
| Function, queue, event bus | Per use only: requests and GB-seconds, requests, custom events | `ListFunctions`, the ARN |
| SNS topic (standard) | Per use only: publishes (the first million a month are free); deliveries to SQS and Lambda cost nothing more | The ARN |
| Hosted zone | Per use only: DNS queries (alias queries to AWS resources are free). **The zone's monthly charge isn't added**: it is in AWS's global price file, not the regional ones | The ARN |
| HTTP API | Per use only: requests (per 512 KB) | The ARN |
| KMS key | $1 a key-month; per use, requests ($0.03 per 10,000), by you and by the services that use it. With rotation, a note: the first and second rotation each add $1 a month (not added) | `GetKeyRotationStatus` |
| EFS file system | Per use only: Standard storage ($0.30 per GB-month); Infrequent Access storage ($0.025) with a lifecycle policy; Elastic throughput reads ($0.03 per GB) and writes ($0.06 per GB). Provisioned throughput: a note, not priced | `DescribeFileSystems`, `DescribeLifecycleConfiguration` |
| Kinesis stream, provisioned | Shard-hours ($0.015); past 24 hours of retention, as many extended shard-hours ($0.020). Per use: PUT payload units (25 KB), and past 7 days long-term retention per GB-month | `DescribeStreamSummary` |
| Kinesis stream, on-demand | Stream-hours ($0.04). Per use: data written ($0.08 per GB), retention past 24 hours ($0.10 per GB-month), past 7 days long-term retention | `DescribeStreamSummary` |

- **Free:** VPCs, subnets, security groups, route tables, internet gateways, listeners, target groups, rules, event source mappings, IAM, standard parameters, launch templates, Auto Scaling groups (their instances and volumes are priced one by one). **Not priced:** Aurora, serverless caches, dedicated hosts, advanced parameters, engines other than PostgreSQL, MySQL and MariaDB, CloudFront distributions (paid per GB and per request at each edge location, which AWS's regional price files don't hold), FIFO SNS topics, EFS provisioned throughput, and kinds the console doesn't know. The KMS, EFS and Kinesis prices in the table are us-east-1's, from AWS's public price files saved on 2026-12-04.
- **Prices:** `GetProducts` with TERM_MATCH filters (region, `locationType = AWS Region`, then the service's own fields), then the product whose usage type, without its region prefix (`USE1-`), starts with the expected one (`BoxUsage:`, `InstanceUsage:`, `NodeUsage:`, `LoadBalancerUsage`). KMS's usage types carry the whole region name (`us-east-1-KMS-Keys`), so its products are found by product family (and group) alone. Each filter was checked against AWS's public price files for us-east-1 (2026-11-25): every one finds exactly one product. Tiers count (DynamoDB's first 25 GB cost $0). A month is 730 hours. Amounts are rounded to cents per line.
- **Where the prices come from:**
  - **With AWS credentials** (the default chain of the process running the API: `AWS_PROFILE`, the `AWS_*` variables, SSO; `AWS_PROFILE=my-profile make be`): AWS's Price List API, live. Only the filters are sent. Prices are kept for a day, in memory. The credentials need `pricing:GetProducts`.
  - **Without, or when AWS refuses or can't be reached: the saved prices** in `prices/<region>.json`, made by `make prices` from AWS's **public price files**, which need no account (`https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/<region>/index.csv`). The files are committed, so a fresh clone has prices. The answer says `source: "saved"` and `savedOn`, and the page says "from AWS's public price list saved on …". A refusal (`ACCESS_DENIED`) is still reported above the saved prices.
  - **Neither** (a region without a saved file, and no credentials): `NO_PRICES`, and the resources are listed without prices.
- **The saved prices** hold, per region, every product the cost rules can ask for: every product matching the fixed part of a rule's filters, with the parts that vary (instance type, engine, volume type) left open. Picking from them gives the same product as `GetProducts` (the first by SKU whose usage type starts with the expected one), and only the fields the rules filter on are kept. `make prices` streams the files without storing them (EC2's is hundreds of MB per region); `REGIONS="us-east-1 eu-west-1"` saves some.
- **For tests only,** `PRICE_LIST_ENDPOINT` points both APIs at a stand-in for the Price List API.
- **Before anything exists:** `POST /api/v1/cost/estimate` takes `{ region, items: [{ id, name, service, type, fact }] }` (the same facts, described by the caller) and answers the same way, with `id` in place of the ARN. The Architecture designer's Cost tab uses it (epic 17).
- tf-demo: $70.91 a month (instance $7.59 and its IPv4 $3.65, volume $0.64, load balancer $16.43 and its two IPv4 addresses $7.30, PostgreSQL $13.14 and storage $2.30, two Valkey nodes $19.86).
- Two design stacks with file systems, streams and keys (2026-12-04): $33.30 and $89.53 a month, the same as their designs' Cost tab.

## Tagging a whole Terraform stack
```hcl
provider "aws" {
  default_tags {
    tags = { Project = "tf-demo", Environment = "emulator" }
  }
}
```
Measured: over a stack without tags, 0 added, 38 changed (tags only), 0 destroyed. Every service took the tags. An instance's root volume is tagged only when it's created. See [terraform.md](terraform.md).

## Prices: the emulator's Pricing API is a sample
The emulator answers the Price List API (`pricing get-products`), but it isn't AWS's list. Outside EC2 it holds one price per service (RDS: only `db.t3.micro` at $0.017, AWS: $0.018 for PostgreSQL; ElastiCache: only `cache.t3.micro`), without fields such as `instanceType`, and EC2 gives dedicated tenancy the price of shared. Cost Explorer answers `NotImplemented`. The console's **Cost** tab never uses it: its prices come from AWS's own Price List API with your AWS credentials, or AWS's public price files saved by `make prices` (see [The cost](#the-cost)).
