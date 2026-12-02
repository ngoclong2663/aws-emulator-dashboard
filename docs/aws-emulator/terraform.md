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
    # add every service your configuration uses
  }
}
```

Set `AWS_CA_BUNDLE=~/.aws/emulator/9297/ca.pem` so the provider trusts the emulator's certificate.

## What we measured

| Check | Result |
|---|---|
| Apply (44 resources: VPC, subnets, IGW, route table, security groups, EC2 instance, load balancer, RDS, ElastiCache, S3, SQS, DynamoDB, EventBridge, Scheduler, Lambda, SSM, IAM) | **All created** with provider 5.x. The load balancer takes 1 minute, the database 80 s and the cache 30 s: the provider waits before it checks |
| Second `plan` | **No changes**: no drift |
| `destroy` | All 44 destroyed |
| The console after apply | Shows everything: the S3 bucket, SQS queue, DynamoDB table, SSM parameter and IAM role (trusted entity `ec2.amazonaws.com`). The VPC page draws the network with the instance, the load balancer, the database and the cache inside their subnets, and the EC2, RDS and ElastiCache pages show them |
| Lambda (2026-12-02) | A Python function zipped by `archive_file`, its role, an SQS trigger and a rule target with `aws_lambda_permission`: 9 added over the older example, nothing changed or destroyed, no drift. An order sent to the bus and a message sent to the queue were both logged by the function |
| `aws_elasticache_replication_group` | Needs `lifecycle { ignore_changes = [port] }`: without it, **every apply replaces the cache and its data is lost**. See [elasticache.md](elasticache.md) |
| **Provider 6.x** | **`aws_s3_bucket` hangs at "Still creating…"**: v6 reads bucket tags through the S3 Control API at `000000000000.s3-control.us-east-1.amazonaws.com`. Even with an `s3control` endpoint, v6 puts the account ID in the host (`000000000000.127.0.0.1`), which can't resolve. The emulator docs list S3 Control as unreachable for this reason. Use 5.x, or keep S3 buckets out of v6 configurations |

## Tips
- **Run Terraform where `127.0.0.1:9297` is the emulator.** The make targets run it in Docker on the emulator container's network; on Linux you can also run it on the host.
- **State is local** (`infra/terraform-example/terraform.tfstate`, git-ignored). The emulator forgets everything when it stops, so after a restart **delete the state file** and apply again. Applying over the old state fails while refreshing it (`InvalidGroupId.Malformed` for the security group, measured).
- Only resources are emulated: an `aws_instance` reaches `running` with IPs, but no machine boots and `user_data` never runs. See [ec2.md](ec2.md).
- To check what your real modules produce, point the same provider block at the emulator in a separate workspace, with `terraform workspace` or a separate backend.
