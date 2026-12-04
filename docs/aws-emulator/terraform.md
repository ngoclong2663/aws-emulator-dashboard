# Terraform with AWS Emulator

> Tested on 2026-11-27 with **AWS Emulator 1.0.635**, Terraform (`hashicorp/terraform:latest` in Docker) and the AWS provider **5.x**.

You can apply Terraform to the emulator, then look at the result in the Emulator Console. The example in [`infra/terraform-example/`](../../infra/terraform-example/main.tf) creates the following and is fully idempotent (a second `plan` says "No changes"):
- a VPC, 2 public + 2 private subnets, an internet gateway, a route table and associations, and a security group;
- an EC2 instance (AMI from the public SSM parameter), behind a load balancer (target group, listener and one rule);
- a PostgreSQL database in the private subnets, with a managed password;
- a Valkey replication group with two nodes, whose security group lets the web servers in;
- an S3 bucket, an SQS queue, a DynamoDB table, an SSM parameter and an IAM role.

```bash
make tf-apply     # create the example stack in the emulator
make tf-plan      # should print "No changes"
make tf-destroy   # remove it
```

## The emulator or your AWS account
The example goes to either, with one variable, `target`:

| | `make tf-apply` (`target = "emulator"`) | `make tf-apply TARGET=aws` (`target = "aws"`) |
|---|---|---|
| Endpoints | The emulator's, with its CA and credentials file | AWS's |
| Credentials | `~/.aws/emulator/<port>/emulator_credentials` | Yours: `AWS_PROFILE` (or the default profile, SSO included), or `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`/`AWS_SESSION_TOKEN`. `~/.aws` is mounted read-only: run `aws sso login` first |
| State | `terraform.tfstate` (workspace `default`) | `terraform.tfstate.d/aws/` (workspace `aws`): the two never mix |
| Applying | Without asking | **Terraform shows the plan and asks.** RDS, ElastiCache, the load balancer and the EC2 instance are billed by the hour: `make tf-destroy TARGET=aws` when you're done |
| `local_deploy` | `true`: the settings point at the containers of `make local-deploy` | `false`: at RDS and ElastiCache |
| S3 bucket | `tf-demo-assets` | `tf-demo-assets-<account ID>`: bucket names are global on AWS |

`AWS_REGION` or `TF_VAR_region` changes the region (default `us-east-1`). `TARGET=aws` is for `infra/terraform-example` only.

**Every resource is tagged** `Project = tf-demo` and `Environment = emulator` or `aws`, by the provider's `default_tags`. `TF_VAR_project` changes the project. The console's **Resources by tag** page lists everything with a tag.

## Keeping your own resources through a restart
The emulator forgets everything when it stops, so anything you want to keep belongs in Terraform. [`infra/terraform-my-app/`](../../infra/terraform-my-app/main.tf) describes the `my-app` VPC and its security group:

```bash
make tf-plan  TF_DIR=terraform-my-app     # "No changes": the file matches what exists
# after an emulator restart:
rm infra/terraform-my-app/terraform.tfstate
make tf-apply TF_DIR=terraform-my-app     # builds it again
```

- **Delete the state after a restart, before anything else.** The emulator gives out predictable IDs, so the same ID may now belong to something else, and Terraform would take it for yours.
- `prevent_destroy` makes Terraform refuse to delete or replace these resources, `make tf-destroy` included.
- To add a resource that already exists, write it in the file, then run `terraform import`. A plan with "0 to change" shows that the file is right.

## Provider configuration

```hcl
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }   # not 6.x, see below
  }
}

variable "emulator" { default = "https://127.0.0.1:9297" }

# The example switches all of this off with target = "aws": see main.tf.
provider "aws" {
  region                   = "us-east-1"
  shared_credentials_files = [pathexpand("~/.aws/emulator/9297/emulator_credentials")]
  skip_metadata_api_check  = true
  s3_use_path_style        = true
  endpoints {
    ec2      = var.emulator
    s3       = var.emulator
    iam      = var.emulator
    sts      = var.emulator
    sqs      = var.emulator
    ssm      = var.emulator
    dynamodb = var.emulator
    elbv2    = var.emulator
    rds      = var.emulator
    elasticache = var.emulator
    # add every service your configuration uses, for example (measured 2026-12-04):
    autoscaling  = var.emulator   # Auto Scaling groups and policies
    sns          = var.emulator
    cloudfront   = var.emulator
    route53      = var.emulator
    apigatewayv2 = var.emulator   # HTTP APIs
    lambda       = var.emulator
    efs          = var.emulator
    kinesis      = var.emulator
    kms          = var.emulator
  }
}
```

Set `AWS_CA_BUNDLE=~/.aws/emulator/9297/ca.pem` so the provider trusts the emulator's certificate.

## What we measured

| Check | Result |
|---|---|
| Apply (49 resources: VPC, subnets, IGW, route table, security groups, EC2 instance, load balancer, RDS, ElastiCache, S3, SQS, DynamoDB, EventBridge, Scheduler, Lambda, SSM, IAM) | **All created** with provider 5.x. The load balancer takes 1 minute, the database 80 s and the cache 30 s: the provider waits before it checks |
| Second `plan` | **No changes**: no drift |
| `destroy` | All 49 destroyed |
| The console after apply | Shows everything: the S3 bucket, SQS queue, DynamoDB table, SSM parameter and IAM role (trusted entity `ec2.amazonaws.com`). The VPC page draws the network with the instance, the load balancer, the database and the cache inside their subnets, and the EC2, RDS and ElastiCache pages show them |
| Lambda (2026-12-02) | A Python function zipped by `archive_file`, its role, an SQS trigger and a rule target with `aws_lambda_permission`: 9 added over the older example, nothing changed or destroyed, no drift. An order sent to the bus and a message sent to the queue were both logged by the function |
| `default_tags` (2026-12-02) | Over the stack without tags: 0 added, 38 changed (tags only), 0 destroyed, then no drift. Every service took the tags. The instance's root volume is tagged only when it's created, as on AWS |
| Finding resources by tag | The emulator answers the Resource Groups Tagging API, but `GetResources` leaves out RDS instances, ElastiCache replication groups and IAM roles, which have the tags: the console reads those from their own services. Subnet groups, policies, permissions, rule targets and schedules don't come back |
| `target = "aws"` | `terraform validate` passes. Not applied: no AWS account was used |
| `aws_elasticache_replication_group` | Needs `lifecycle { ignore_changes = [port] }`: without it, **every apply replaces the cache and its data is lost**. See [elasticache.md](elasticache.md) |
| Auto Scaling, NAT gateway, SNS, CloudFront, Route 53, API Gateway, EFS, Kinesis, KMS (2026-12-04) | A probe stack of 37 resources applied in about 55 s, then **no changes** on a second plan, then destroyed. The slowest: the CloudFront distribution (30 s to create, 45 s to destroy), Route 53 zones and records (15 s each), the Kinesis stream (20 s). Provider 5.x names the stream `aws_kinesis_stream`; there is no `aws_kinesis_data_stream`. Destroying the bucket failed until it was emptied (`BucketNotEmpty`), as on AWS. Per service: [autoscaling.md](autoscaling.md), [vpc.md](vpc.md#nat-gateway), [sns.md](sns.md), [cloudfront.md](cloudfront.md), [route53.md](route53.md), [apigateway.md](apigateway.md), [efs.md](efs.md), [kinesis.md](kinesis.md), [kms.md](kms.md) |
| EFS, Kinesis and KMS with the data stores a key encrypts (2026-12-04) | A second probe of 27 resources (a key with a policy and an alias; a bucket, queue, table, secret, database, file system and stream encrypted with it; a Lambda function triggered by the stream) applied, then **no changes** on a second plan, then destroyed. The database took 80 s to create and 60 s to destroy, each stream 10 s to destroy. See [efs.md](efs.md), [kinesis.md](kinesis.md), [kms.md](kms.md) |
| **Provider 6.x** | **`aws_s3_bucket` hangs at "Still creating…"**: v6 reads bucket tags through the S3 Control API at `000000000000.s3-control.us-east-1.amazonaws.com`. Even with an `s3control` endpoint, v6 puts the account ID in the host (`000000000000.127.0.0.1`), which can't resolve. The emulator docs list S3 Control as unreachable for this reason. Use 5.x, or keep S3 buckets out of v6 configurations |

## A design's Terraform (architecture designer)
The console's **Architecture designer** (`/designer`, [epic 17](../../pdm/epic17_architecture_designer/epic17_architecture_designer.md)) writes Terraform for a design on its **Terraform** tab: `main.tf`, `outputs.tf`, `design.json`, a README and a `.gitignore`, in `<name>-terraform.zip`. It has the example's skeleton (`target`, `project`, `region`, `emulator_port`, the same provider block, `default_tags`), so it applies the same way:

```bash
unzip ~/Downloads/shop-terraform.zip -d infra/design-shop   # infra/design-*/ is git-ignored
make tf-apply TF_DIR=design-shop                             # the emulator
make tf-apply TF_DIR=design-shop TARGET=aws AWS_PROFILE=<you>   # your AWS account: billed, asks first
make tf-destroy TF_DIR=design-shop
```

`TARGET=aws` works for `terraform-example` and `design-*` folders only. The provider block always lists the endpoints `ec2`, `s3`, `iam`, `sts`, `sqs`, `ssm`, `dynamodb`, `elbv2`, `rds`, `elasticache`, `events`, `lambda` and `secretsmanager`, plus `autoscaling`, `sns`, `cloudfront`, `route53`, `apigatewayv2`, `efs`, `kinesis` and `kms` only when the design has an Auto Scaling group, a topic, a distribution, a hosted zone, an HTTP API, a file system, a stream or a key, so older designs keep the same provider block. Every resource is tagged `Project=<design name>`, so Resources by tag shows the stack with its diagram and cost.

Measured on 1.0.635 (2026-12-03) with three designs that use every option: 41, 72 and 17 resources applied with no error, then **no changes** on a second plan, then destroyed and applied again. On each, Resources by tag gave the same cost as the design. What the designs needed beyond the example:

| Check | Result |
|---|---|
| Arm instances | The `al2023-ami-kernel-default-arm64` parameter returns an AMI; a `t4g.small` starts from it |
| Lambda behind an ALB | `target_type = "lambda"` groups, their permission and attachment, and path rules apply and re-plan clean |
| MySQL, Redis | `engine_version = "8.0"` (MySQL, Multi-AZ) and `"7.1"` (Redis OSS) apply |
| Cache URL | A replication group's `port` is null: write `:6379` (see [elasticache.md](elasticache.md)) |
| Secrets | `recovery_window_in_days = 0` deletes at once, so the name can be used again on the next apply |
| FIFO queue as a rule target | Needs `sqs_target { message_group_id }`; with a dead-letter queue (also FIFO) and `redrive_policy`, applies clean |

**Back from the emulator:** Resources by tag's **Open as a design** reads an applied stack back as a design (see [tagging.md](tagging.md#open-as-a-design)). For the 3 templates and the 3 designs above, the regenerated Terraform equals the applied one block for block (measured 2026-12-03). So it did for two designs with EFS file systems, Kinesis streams and KMS keys (2026-12-04, 63 and 48 blocks, every one equal), whose stacks also cost what their designs did ($33.30 and $89.53). A parameter and a key are tagged `Name = <component name>`, since AWS keeps that name nowhere else (a key's alias is made, but not read back). Terminated instances still show in the tagging API for a while after a destroy, so they are left out.

## Tips
- **Run Terraform where `127.0.0.1:9297` is the emulator.** The make targets run it in Docker on the emulator container's network; on Linux you can also run it on the host.
- **State is local** (`infra/terraform-example/terraform.tfstate`, git-ignored). The emulator forgets everything when it stops, so after a restart **delete the state file** and apply again. Applying over the old state fails while refreshing it (`InvalidGroupId.Malformed` for the security group, measured).
- Only resources are emulated: an `aws_instance` reaches `running` with IPs, but no machine boots and `user_data` never runs. See [ec2.md](ec2.md).
- To check what your real modules produce, point the same provider block at the emulator in a separate workspace, with `terraform workspace` or a separate backend.
