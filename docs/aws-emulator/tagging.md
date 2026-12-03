# Resource Groups Tagging API in AWS Emulator

> Measured on 2026-12-02 with **AWS Emulator 1.0.635**, the tf-demo stack applied with `default_tags`.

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
| Found | VPCs, subnets, security groups, route tables, internet gateways, EC2 instances and volumes, load balancers, listeners, listener rules, target groups, S3 buckets, SQS queues, DynamoDB tables, Lambda functions and event source mappings, EventBridge buses and rules, SSM parameters, Secrets Manager secrets |
| **Not found, though tagged** | **RDS instances, ElastiCache replication groups, IAM roles.** Their own services return the tags (`DescribeDBInstances`, `elasticache list-tags-for-resource`, `iam list-role-tags`). `--resource-type-filters rds:db` returns nothing too |
| Not found | DB and cache subnet groups, rule targets, policies, permissions, attachments, schedules: either not taggable, or not indexed |
| Untagged resources | Never returned, as on AWS |
| A new DynamoDB table | Returned a few seconds after `CreateTable` (its tags are there at once: `ListTagsOfResource`) |

Of tf-demo's 49 Terraform resources, the tagging API returns 32; with RDS, ElastiCache and IAM read from their own services, the console finds 36. The rest can't carry tags.

## In the console
**Resources by tag** (`/resources?key=Project&value=tf-demo`): pick a tag key and a value (or all values), and see every resource with it, with its service, type, ID, VPC and other tags, and a link to its page. Both APIs (`GET /api/v1/tags`, `GET /api/v1/tags/resources?key=&value=`) read the tagging API, then add RDS instances and clusters, ElastiCache replication groups, standalone clusters and serverless caches, and IAM roles. Keys that start with `aws:` are set by AWS and left out of the picker.

### The diagram
The **Diagram** tab (`&view=diagram`) draws the same resources with their links, which both APIs read from each service (`GET /api/v1/tags/diagram?key=&value=`):

| Line | Read from |
|---|---|
| Load balancer → its targets, labelled with the listener (`HTTP :80`) | `DescribeListeners`, `DescribeRules` (forward actions), `DescribeTargetHealth` |
| Event bus → rule → its targets | The rule's ARN (`rule/<bus>/<name>`), `ListTargetsByRule` |
| Queue → function (`triggers`) | `ListEventSourceMappings` |
| One resource → another (`TCP 5432`) | A security group rule that lets the first one's group in to the second one's (`DescribeSecurityGroups`), with each resource's groups from `DescribeInstances`, `DescribeLoadBalancers`, `DescribeDBInstances`, `DescribeCacheClusters`, `ListFunctions` |
| Public or private subnet | The subnet's route table (or its VPC's main table) has a route to an `igw-` |

Measured on tf-demo: every one of these answers in the emulator, and the diagram shows all 8 of tf-demo's links. **Download .drawio** saves the same picture for draw.io (diagrams.net) with AWS's architecture icons, made to the rules of the `aws-architecture-diagram` skill (AWS's `deploy-on-aws` plugin in the Claude plugin marketplace); its validator passes on the file.

### The cost
The **Cost** tab (`&view=cost`) estimates what the tagged resources would cost a month on AWS (`GET /api/v1/tags/cost?key=&value=`). What each resource is comes from the emulator; its price comes from **AWS's real Price List API**, never from the emulator's sample (below).

| Resource | Monthly charge | Read from |
|---|---|---|
| Instance (running) | Instance hours (type, Linux or Windows, shared or dedicated), its public IPv4 address unless it's an Elastic IP | `DescribeInstances`, `DescribeAddresses` |
| Volume | GB-months of its type | `DescribeVolumes` |
| Load balancer | Hours; public IPv4 addresses, one per zone when internet-facing. LCUs per use | `DescribeLoadBalancers` |
| DB instance | Hours (class, engine, Single-AZ or Multi-AZ), storage GB-months | `DescribeDBInstances` |
| Cache | Node-hours (node type, engine, nodes) | `DescribeReplicationGroups`, `DescribeCacheClusters` |
| Bucket, table | Storage stored (S3 Standard; DynamoDB). Provisioned tables: capacity unit-hours; on-demand: request units per use | `ListObjectsV2`, `DescribeTable` |
| NAT gateway, Elastic IP, secret | Hours, IPv4 hours, the secret's month | The ARN |
| Function, queue, event bus | Per use only: requests and GB-seconds, requests, custom events | `ListFunctions`, the ARN |

- **Free:** VPCs, subnets, security groups, route tables, internet gateways, listeners, target groups, rules, event source mappings, IAM, standard parameters. **Not priced:** Aurora, serverless caches, dedicated hosts, advanced parameters, engines other than PostgreSQL, MySQL and MariaDB.
- **Prices:** `GetProducts` with TERM_MATCH filters (region, `locationType = AWS Region`, then the service's own fields), then the product whose usage type, without its region prefix (`USE1-`), starts with the expected one (`BoxUsage:`, `InstanceUsage:`, `NodeUsage:`, `LoadBalancerUsage`). Each filter was checked against AWS's public price files for us-east-1 (2026-11-25): every one finds exactly one product. Tiers count (DynamoDB's first 25 GB cost $0). A month is 730 hours. Amounts are rounded to cents per line.
- **Credentials:** the default chain (`AWS_PROFILE`, the `AWS_*` variables, SSO) of the process running the API: `AWS_PROFILE=my-profile make be`. Without any, the tab lists the resources and says so (`NO_CREDENTIALS`); refused credentials say `ACCESS_DENIED` (they need `pricing:GetProducts`). Only the filters are sent. Prices are kept for a day, in memory.
- **For tests only,** `PRICE_LIST_ENDPOINT` points both APIs at a stand-in for the Price List API.
- **Before anything exists:** `POST /api/v1/cost/estimate` takes `{ region, items: [{ id, name, service, type, fact }] }` (the same facts, described by the caller) and answers the same way, with `id` in place of the ARN. The Architecture designer's Cost tab uses it (epic 17).
- tf-demo: $70.91 a month (instance $7.59 and its IPv4 $3.65, volume $0.64, load balancer $16.43 and its two IPv4 addresses $7.30, PostgreSQL $13.14 and storage $2.30, two Valkey nodes $19.86).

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
The emulator answers the Price List API (`pricing get-products`), but it isn't AWS's list. Outside EC2 it holds one price per service (RDS: only `db.t3.micro` at $0.017, AWS: $0.018 for PostgreSQL; ElastiCache: only `cache.t3.micro`), without fields such as `instanceType`, and EC2 gives dedicated tenancy the price of shared. Cost Explorer answers `NotImplemented`. The console's **Cost** tab never uses it: its prices come from AWS's own Price List API, with your AWS credentials (see [The cost](#the-cost)).
