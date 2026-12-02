# Epic 16: Resources by tag

| | |
|---|---|
| **Status** | Planned (2026-12-02). M1 and M2 to build, M3 after |
| **Goal** | A developer applies one Terraform stack to the emulator or to real AWS. In the console, they pick a tag such as `Project = tf-demo` and see every resource the stack made, with a diagram |
| **Depends on** | The Terraform example (Epic 15), the service pages it links to (Epics 1–14) |
| **Background** | [terraform.md](../../docs/aws-emulator/terraform.md), [local-deployment.md](../../docs/local-deployment.md) |

## Recommendation
**Build M1 and M2, then M3.** This is an experiment and is kept simple: no generator, cost estimate or service picker.

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: One Terraform, two targets** | **Yes** | The same stack goes to the emulator or to real AWS by one variable, and tags everything it makes, so the console can find it |
| **M2: Resources by tag** | **Yes** | One page answers "what did my stack make?" across every service |
| **M3: Diagram** | **Yes** | The same resources drawn with their links, and a `.drawio` download. Drawn with the draw.io diagram skill from the Claude marketplace, so the AWS icons are right |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-02)
tf-demo was applied to a separate emulator with `default_tags { Project = "tf-demo", Environment = "local" }`: 49 resources, no error.

| Fact | Design impact |
|---|---|
| The Resource Groups Tagging API (`GetResources`, `GetTagKeys`, `GetTagValues`) answers | The page is built on it |
| It finds 32 of the 49: VPC, subnets, security groups, route table, internet gateway, EC2 instance and its volume, load balancer, listener, listener rule, target group, S3 bucket, SQS queues, DynamoDB table, Lambda function and event source mapping, EventBridge bus and rules, SSM parameters | Listed as it returns them |
| **RDS instances, ElastiCache replication groups and IAM roles carry the tags but aren't returned**, not even with `--resource-type-filters rds:db` | Both APIs add them from their own services: `DescribeDBInstances` (tags included), ElastiCache `ListTagsForResource`, IAM `ListRoleTags` |
| Rule targets, policies, permissions, attachments, subnet groups and schedules don't come back | They aren't tagged resources (or the emulator doesn't index them); the diagram shows the links some of them make |
| The RDS managed secret has only AWS tags (`aws:rds:…`) | Keys starting with `aws:` are left out of the picker |
| An untagged resource never appears | M1 tags the whole stack |

## Design
### M1: Terraform
```
variable target = "emulator" | "aws"      (default emulator)
provider "aws"
  emulator → the emulator's endpoints, CA and credentials file, path-style S3 (as today)
  aws      → no endpoints: the default AWS credential chain (AWS_PROFILE, env keys, SSO)
  default_tags { Project = var.project, Environment = var.target }
local_deploy defaults to (target == emulator): on AWS, SSM points at RDS and ElastiCache
```
- **Names that must be unique on AWS:** the S3 bucket gets the account ID as a suffix on AWS only, so the emulator's bucket isn't replaced.
- **Two states that never mix:** the emulator stays in the default workspace (your current state is kept). `TARGET=aws` uses the workspace `aws`.
- **`make tf-apply TARGET=aws`** runs Terraform without the emulator's network, CA or credentials. It mounts `~/.aws` read-only and passes `AWS_PROFILE`, `AWS_REGION` and the `AWS_*` key variables. It **asks before applying**: no `-auto-approve` on a real account. `tf-plan` and `tf-destroy` work the same way.
- **Real AWS costs money:** the stack has an RDS instance, an ElastiCache group, a load balancer and an EC2 instance. The guide says so, and how to destroy it.

### M2: the page
`/resources` ("Resources by tag"), a service in `services.ts`, with its own side navigation.
1. Pick a tag key, then a value. Each shows how many resources have it.
2. A table: name (the `Name` tag, or the ID), service, type, ID, VPC, and the other tags. Filter by text and service. The name links to the resource's page in the console when there is one.
3. The tag goes into the URL (`/resources?key=Project&value=tf-demo`), so it can be bookmarked.

**API contract** (Next.js and Rust, at parity)

| Method | Path | Answer |
|---|---|---|
| GET | `/api/v1/tags` | `{ tags: [{ key, values: [{ value, count }] }] }`: every user tag in use, sorted, without `aws:` keys |
| GET | `/api/v1/tags/resources?key=K&value=V` | `{ resources: [{ arn, service, type, id, name, vpcId, tags: {k: v} }] }`, sorted by service, type, name |

- Both read every page of `GetResources`, then add RDS instances, ElastiCache replication groups and IAM roles from their own APIs.
- `vpcId` is read for subnets, security groups, route tables, internet gateways and instances, so the table can say which network each belongs to and link to it.
- Errors: `TAG_KEY_REQUIRED` (400) when `key` is missing. An unknown tag answers an empty list.
- Links are made by the UI from `service`, `type` and `id`.

### M3: the diagram
Drawn from the resources' own links, the same picture on the page and in the download:
VPC → subnets → instance, load balancer, database, cache; load balancer → target group → instance; queue → Lambda function (event source mapping); rule → queue or function (targets); S3, DynamoDB, SSM and IAM outside the VPC.
- **Download .drawio**, made with the draw.io diagram skill from the Claude marketplace, so the AWS shapes (`mxgraph.aws4.*`) and groups (VPC, subnet) are the right ones. The console's own preview uses its own icons (no AWS logos in the UI).
- API: `GET /api/v1/tags/diagram?key=K&value=V`, contract written when M3 starts.

## Scope
**In scope:** M1 and M2 as above. M3: the diagram and the `.drawio` download.

**Out of scope**
- The console never calls real AWS. Resources on AWS are seen in the AWS console (its Tag Editor does the same).
- Editing tags, resource groups (`CreateGroup`), cost.
- Services the console doesn't show yet (their resources are listed without a link).

## User stories
- **RT-1:** Apply the same Terraform to the emulator or to my AWS account with one variable, with my own AWS credentials for AWS.
- **RT-2:** Every resource my stack makes carries my project's tags.
- **RT-3:** Pick a tag and see every resource that has it, across services, with a link to each.
- **RT-4 (M3):** See those resources as a diagram, and download it for draw.io.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: Two targets | RT-1, RT-2 | On a separate emulator: today's stack, then the new one, changes tags only (no resource replaced); a fresh apply tags all 49. `terraform validate` passes with `target = "aws"` |
| M2: Resources by tag | RT-3 | Both APIs list the same resources for `Project = tf-demo`, 0 parity mismatches; the page passes a browser test and the design checks |
| M3: Diagram | RT-4 | The diagram shows every link above for tf-demo, and the `.drawio` file opens in draw.io with AWS shapes |

## Build plan
1. M1: the Terraform variable and tags, the Makefile's `TARGET`, the guide. Tested on a separate emulator, never on yours; applying it to your tf-demo is your call.
2. M2: Next.js API, then Rust, then parity steps, then the page, a browser test and the design checks.
3. M3: find and load the draw.io skill, then the diagram API and view.
