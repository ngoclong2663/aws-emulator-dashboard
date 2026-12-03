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

Of tf-demo's 49 Terraform resources, the tagging API returns 32; with RDS, ElastiCache and IAM read from their own services, the console finds 36. The rest can't carry tags.

## In the console
**Resources by tag** (`/resources?key=Project&value=tf-demo`): pick a tag key and a value (or all values), and see every resource with it, with its service, type, ID, VPC and other tags, and a link to its page. Both APIs (`GET /api/v1/tags`, `GET /api/v1/tags/resources?key=&value=`) read the tagging API, then add RDS instances and clusters, ElastiCache replication groups, standalone clusters and serverless caches, and IAM roles. Keys that start with `aws:` are set by AWS and left out of the picker.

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
The emulator answers the Price List API (`pricing get-products`), but it isn't AWS's list. Outside EC2 it holds one price per service (RDS: only `db.t3.micro` at $0.017, AWS: $0.018 for PostgreSQL; ElastiCache: only `cache.t3.micro`), without fields such as `instanceType`, and EC2 gives dedicated tenancy the price of shared. Cost Explorer answers `NotImplemented`. Real prices come from AWS's own Price List API, with real AWS credentials ([epic 16](../../pdm/epic16_resources_by_tag/epic16_resources_by_tag.md), M4).
