# Epic 16: Resources by tag

| | |
|---|---|
| **Status** | M1 and M2 built (2026-12-02), M3 and M4 built (2026-12-03) |
| **Goal** | A developer applies one Terraform stack to the emulator or to real AWS. In the console, they pick a tag such as `Project = tf-demo` and see every resource the stack made, with a diagram and what it would cost on AWS |
| **Depends on** | The Terraform example (Epic 15), the service pages it links to (Epics 1–14) |
| **Background** | [tagging.md](../../docs/aws-emulator/tagging.md), [terraform.md](../../docs/aws-emulator/terraform.md), [local-deployment.md](../../docs/local-deployment.md) |

## Recommendation
**Build M1 and M2, then M3 and M4.** This is an experiment and is kept simple: no generator or service picker.

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: One Terraform, two targets** | **Yes** | The same stack goes to the emulator or to real AWS by one variable, and tags everything it makes, so the console can find it |
| **M2: Resources by tag** | **Yes** | One page answers "what did my stack make?" across every service |
| **M3: Diagram** | **Yes** | The same resources drawn with their links, and a `.drawio` download. Drawn with the draw.io diagram skill from the Claude marketplace, so the AWS icons are right |
| **M4: Cost** | **Yes** | What the tagged resources would cost a month on AWS, from AWS's real prices |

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
| **The emulator's Price List API (`GetProducts`) is a sample, not AWS's list.** Outside EC2 it holds one price per service: RDS only `db.t3.micro` at $0.017 (AWS: $0.018 for PostgreSQL), ElastiCache only `cache.t3.micro`, without `instanceType` or engine. EC2 gives dedicated the price of shared | M4 never prices from the emulator |
| The emulator's Cost Explorer answers `NotImplemented` | No actual spend |
| AWS's public price files need no credentials, but EC2's is 485 MB (us-east-1) | Too heavy to load on a 16 GB machine. M4 uses AWS's Price List API instead. Later (epic 18 M0) `make prices` **streams** them line by line and saves only what the cost rules need in `prices/<region>.json`, used without credentials |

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
- Errors: `VALIDATION_FAILED` (400) when `key` is missing or longer than 128 characters, or `value` longer than 256, like every other query. An unknown tag answers an empty list.
- Links are made by the UI from `service`, `type` and `id`.

### M3: the diagram
Drawn from the resources' own links, the same picture on the page and in the download:
VPC → subnets → instance, load balancer, database, cache; load balancer → target group → instance; queue → Lambda function (event source mapping); rule → queue or function (targets); S3, DynamoDB, SSM and IAM outside the VPC.
- **Download .drawio**, made with the draw.io diagram skill from the Claude marketplace, so the AWS shapes (`mxgraph.aws4.*`) and groups (VPC, subnet) are the right ones. The console's own preview uses its own icons (no AWS logos in the UI).
- API: `GET /api/v1/tags/diagram?key=K&value=V` (same query and errors as `/tags/resources`):
```json
{
  "nodes": [{ "arn": "…", "service": "ec2", "type": "instance", "id": "i-…", "name": "tf-web", "vpcId": "vpc-…",
              "subnetIds": ["subnet-…"], "zone": null, "public": null }],
  "links": [{ "from": "<arn>", "to": "<arn>", "kind": "listener", "label": "HTTP :80" }]
}
```
  - `nodes`: the same resources as `/tags/resources`, in the same order, without tags. `subnetIds` (sorted) for instances, load balancers, databases, caches and functions in a VPC; `zone` and `public` (its route table leads to an internet gateway) for subnets, else `null`.
  - `links`, sorted by `from`, `to`, `kind`, `label`, both ends tagged: `listener` load balancer → target group (`"HTTP :80"`), `target` target group → its targets (`"port 80"`) and rule → its targets, `trigger` queue or stream → function (event source mapping), `rule` event bus → rule, `network` a security group rule lets one resource reach another (`"TCP 5432"`, `"TCP 80-90"`, `"All traffic"`).
  - The page draws from these: the layout, the preview and the `.drawio` file are made in the browser from one layout, so the two pictures are the same.

### M4: cost
An **estimate** of what the tagged resources would cost a month on AWS, on demand, in the stack's region:
- **What is counted** comes from the emulator: each instance's type, its volumes' size and type, a public IPv4 address, each database's class, engine and storage, each cache's node type and node count, each load balancer's hours, NAT gateways, secrets, the size stored in each bucket and table.
- **Prices** come from **AWS's real Price List API** (`GetProducts`, free), signed with your own AWS credentials (the same as `TARGET=aws`: `AWS_PROFILE`, or the default chain). Only the filter (service, instance type, region) is sent. Prices are cached for a day.
- **Paid per use** (Lambda, SQS, EventBridge requests, load balancer LCUs, data transfer) is shown as a price per unit, not added to the total.
- **Without AWS credentials,** the page lists the resources and says how to add a profile. Nothing is guessed. *(Since epic 18 M0: it uses AWS's public prices saved by `make prices`, and says so.)*
- The page says it's an estimate: free tier, savings plans, reserved instances and taxes aren't counted.
- API: `GET /api/v1/tags/cost?key=K&value=V` (same query and errors as `/tags/resources`):
```json
{
  "region": "us-east-1", "currency": "USD", "hoursPerMonth": 730,
  "source": "aws", "problem": null,
  "items": [{ "arn": "…", "service": "ec2", "type": "instance", "id": "i-…", "name": "tf-web", "vpcId": "vpc-…",
              "charge": "fixed",
              "lines": [{ "label": "t3.micro, Linux", "quantity": "730", "unit": "hours", "unitPrice": "0.0104", "monthly": "7.59" }],
              "perUse": [], "monthly": "11.24", "note": null }],
  "total": "70.91", "unpriced": 0
}
```
  - `items`: the same resources as `/tags/resources`, in the same order, without tags. `charge`: `fixed` (monthly lines), `use` (only per-use prices), `free`, `unpriced` (with a `note`). Decimals are strings: `unitPrice` as AWS's list gives it, without trailing zeros (the tier the quantity reaches); `monthly` rounded half up to cents per line; amounts are computed in integers, so both APIs give the same digits.
  - `perUse`: `{ label, unit, unitPrice }`, not in the total (Lambda, SQS, EventBridge, LCUs, on-demand DynamoDB, NAT data, secret API calls).
  - `source`: `"aws"`, `"saved"` (epic 18 M0, with `savedOn`), or `null` when there are no prices (`problem`) or nothing needed one. `problem`: `{ code, message }` with `NO_PRICES` (was `NO_CREDENTIALS` before saved prices), `ACCESS_DENIED` or `PRICE_LIST_FAILED`; the resources and quantities are still listed, with `null` prices. `unpriced`: monthly lines AWS's list has no price for.

## Scope
**In scope:** M1 and M2 as above. M3: the diagram and the `.drawio` download. M4: the monthly estimate.

**Out of scope**
- The console never reads resources on real AWS: they are seen in the AWS console (its Tag Editor does the same). The only call to AWS is M4's Price List API.
- Editing tags, resource groups (`CreateGroup`), actual spend (Cost Explorer), cost of resources that aren't tagged.
- Services the console doesn't show yet (their resources are listed without a link).

## User stories
- **RT-1:** Apply the same Terraform to the emulator or to my AWS account with one variable, with my own AWS credentials for AWS.
- **RT-2:** Every resource my stack makes carries my project's tags.
- **RT-3:** Pick a tag and see every resource that has it, across services, with a link to each.
- **RT-4 (M3):** See those resources as a diagram, and download it for draw.io.
- **RT-5 (M4):** See what those resources would cost a month on AWS, per resource and in total.

## Built (M1 and M2)
- **Terraform:** `target` (`emulator` or `aws`), `project` and `region` variables; `default_tags` with `Project` and `Environment`; `local_deploy` follows the target; the bucket gets the account ID on AWS. `make tf-plan|tf-apply|tf-destroy TARGET=aws` runs Terraform with your `~/.aws` (read-only) and `AWS_*` variables, in workspace `aws`, and asks before changing anything; the emulator's runs pin workspace `default`.
- **Tested on a separate emulator:** today's stack, then the new one: 0 added, 38 changed (tags only), 0 destroyed, then no drift. `terraform validate` passes with `target = "aws"`; `make tf-plan TARGET=aws` without credentials stops at "No valid credential sources", never reaching the emulator. `target = "nope"` is refused.
- **Page** `/resources` (Resources by tag, its own service in the navigation): tag key and value pickers in the URL, a text and a service filter, a table with name, service, type, ID, VPC and other tags, links to 20 kinds of console pages.
- **APIs:** `GET /api/v1/tags` and `GET /api/v1/tags/resources` in Next.js and Rust (crate `tags`). For tf-demo: 36 resources (32 from the tagging API, RDS, ElastiCache and 3 IAM roles from their own services), byte-identical in both APIs. 21 parity steps (full suite: 1684 steps, 0 mismatches); the browser test passed 56 of 56, the design checks found only the warnings every page has.

## Built (M3)
- **Skill:** `aws-architecture-diagram` from AWS's `deploy-on-aws` plugin (Claude plugin marketplace, awslabs/agent-plugins at the reviewed commit `c93ce03`). The `.drawio` follows its rules: uncompressed `mxfile > diagram > mxGraphModel`, only `mxgraph.aws4.*` shapes from its registry, a 48×48 service icon in a 120×120 category box with the category tint, the AWS Cloud, Region (decoration only), VPC and public/private subnet group shapes, `light-dark()` fills, Helvetica, a title block with the orange rule, edge labels as their own cells, no background. Its validator passes and its fixers change nothing (they moved the load balancer from compute to networking colours, now done). Rendered with draw.io's own exporter to check the icons. Left out on purpose: step badges and the legend, which narrate a flow the console can't know.
- **API:** `GET /api/v1/tags/diagram` in Next.js and Rust (`domain/diagram.rs` holds the matching, `adapters/aws_diagram.rs` reads only the kinds present). For tf-demo: 37 nodes, 8 links after drawing (listener + target as one line, two rules, a rule target, the event source mapping, web → database 5432, web → cache 6379), byte-identical in both APIs on 6 queries.
- **Page:** a Resources / Diagram tab on `/resources` (`&view=diagram` in the URL). Groups: VPC, then public and private subnet tiers, the internet gateway at the VPC's top; outside the VPC, columns that follow the links, then what has no line (more than 3 of one type are one box, "6 parameters"), and IAM roles in "Auxiliary services". Lines run in the gaps between boxes, never through one. Subnets, security groups, route tables, listeners, target groups, event source mappings and volumes are groups or lines, listed under the diagram. Boxes link to their pages. "Download .drawio" saves `Project-tf-demo.drawio`; the preview uses the console's icons, the file AWS's.
- **Tests:** 15 more parity steps (an event bus, a rule and its queue target with the tag; tf-demo's diagram compared exactly): full suite 1699 steps, both mismatches the known timing ones in older EC2 and VPC steps. Browser test 34 of 34, including the downloaded file, which passes the skill's validator. Design checks: the colours of AWS's categories (8 hues) are kept on purpose; the rest are the warnings every page has.

## Built (M4)
- **Prices:** AWS's Price List API (`GetProducts`) with the user's own credentials (the default chain of the process running the API: `AWS_PROFILE=my-profile make be`), never the emulator's sample. Every filter was checked against AWS's public price files for us-east-1 (2026-11-25, downloaded once with the user's approval, no credentials): each finds exactly one product. EC2's file (300 MB) wasn't downloaded: its filters were checked against the emulator's sample, which has AWS's EC2 fields. Prices are kept for a day in memory; errors aren't kept.
- **What is counted:** instances (hours, public IPv4 unless an Elastic IP), volumes, load balancers (hours, one public IPv4 per zone when internet-facing), DB instances (hours, storage), caches (node-hours), buckets and tables (storage; provisioned capacity), NAT gateways, Elastic IPs, secrets. Per use: LCUs, Lambda, SQS, EventBridge custom events, on-demand DynamoDB, NAT data, secret API calls. Free and not-priced kinds are listed under the tables.
- **API:** `GET /api/v1/tags/cost` in Next.js and Rust (`domain/cost.rs`, `adapters/aws_cost.rs`, `adapters/price_list.rs`). For tf-demo: **$70.91 a month**, byte-identical in both APIs, each unit price equal to AWS's files (t3.micro $0.0104, gp3 $0.08, public IPv4 $0.005, ALB $0.0225, RDS PostgreSQL db.t3.micro $0.018 and gp2 $0.115, Valkey cache.t3.micro $0.0136). Without credentials both answer `NO_CREDENTIALS` with the resources listed; refused credentials `ACCESS_DENIED`.
- **Tested without AWS credentials:** a local stand-in for the Price List API serves AWS's price files (`PRICE_LIST_ENDPOINT`, tests only), so both APIs were run end to end with real prices. Checking against the live API waits for an AWS profile on this machine.
- **Page:** a Cost tab (`&view=cost`): the estimated total, monthly charges per resource (usage, unit price, monthly), prices paid per use, what is free or not priced, and what the estimate leaves out.
- **Tests:** 16 more parity steps (a tagged secret, provisioned table and FIFO queue; tf-demo's cost compared exactly): full suite 1715 steps, 0 mismatches, with prices from the stand-in. Without credentials both APIs gave byte-identical answers too. 4 more Rust tests (money, region prefixes, product choice, plans). Browser test 33 of 33. Design checks: only the warnings every page has.

| Milestone | Stories | Done when |
|---|---|---|
| M1: Two targets | RT-1, RT-2 | On a separate emulator: today's stack, then the new one, changes tags only (no resource replaced); a fresh apply tags all 49. `terraform validate` passes with `target = "aws"` |
| M2: Resources by tag | RT-3 | Both APIs list the same resources for `Project = tf-demo`, 0 parity mismatches; the page passes a browser test and the design checks |
| M3: Diagram | RT-4 | The diagram shows every link above for tf-demo, and the `.drawio` file opens in draw.io with AWS shapes |
| M4: Cost | RT-5 | For tf-demo, each fixed price matches AWS's price list, both APIs agree, and without credentials the page says so |

## Build plan
1. M1: the Terraform variable and tags, the Makefile's `TARGET`, the guide. Tested on a separate emulator, never on yours; applying it to your tf-demo is your call.
2. M2: Next.js API, then Rust, then parity steps, then the page, a browser test and the design checks.
3. M3: find and load the draw.io skill, then the diagram API and view.
4. M4: the Price List client with your credentials (asked before any call to AWS), then the cost API and view.
