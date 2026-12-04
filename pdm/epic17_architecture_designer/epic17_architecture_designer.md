# Epic 17: Architecture designer

| | |
|---|---|
| **Status** | M1 to M4 built (2026-12-03) |
| **Goal** | A solution architect picks AWS services and their options in the console, sees the architecture as a diagram and what it would cost a month on AWS, then downloads Terraform that applies the same design to the emulator or to real AWS |
| **Depends on** | Resources by tag (Epic 16: diagram layout, `.drawio` export, cost rules, Price List client), the Terraform example and `make tf-apply` (Epics 15 and 16) |
| **Background** | [tagging.md](../../docs/aws-emulator/tagging.md), [terraform.md](../../docs/aws-emulator/terraform.md), [local-deployment.md](../../docs/local-deployment.md) |

## Why
Epic 16 works **after** the fact: apply Terraform, then see what it made, its diagram and its cost. This epic works **before** it: design first, see the diagram and cost while choosing, then get the Terraform. Applying that Terraform closes the loop: Resources by tag, filtered on the design's `Project` tag, then shows the same resources, diagram and cost as the design.

```
Design (pick services, options, links)
  ├─→ Diagram   (live, + .drawio)
  ├─→ Cost      (AWS prices, per month)
  └─→ Terraform (.zip) ─→ make tf-apply TF_DIR=design-<name> [TARGET=aws]
                               └─→ Resources by tag: Project = <name>  (same resources, diagram, cost)
```

## Recommendation
**Build M1 to M3; decide on M4 after using it.** Keep it as a form, not a drawing tool. The diagram is drawn for you by epic 16's layout.

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: Design and diagram** | **Yes** | Pick services from a fixed list, set their options, link them; the diagram redraws as you go. Most of the drawing code exists |
| **M2: Cost of a design** | **Yes** | Epic 16's cost rules start from "what a resource is" (a fact), not from the emulator, so a design can be priced before anything exists |
| **M3: Terraform** | **Yes** | The step that makes the design real. tf-demo is the proven template for every service in the list |
| **M4: Templates and "start from a tag"** | Maybe | Ready designs (3-tier web app, queue worker) and turning an applied stack back into a design. Worth it only if M1 to M3 get used |

## What already exists and is reused
| Need | From epic 16 | Change |
|---|---|---|
| Diagram layout, preview, `.drawio` | `features/tags/diagram/layout.ts`, `drawio.ts`, `TagDiagramView` work from nodes and links | Kept where it is: `layoutNodes(input, { title, subtitle, links })` takes any nodes and links, and a `uses` line kind (IAM access) for designs. The design turns into the same nodes and links |
| Cost rules | `server/tags/cost-rules.ts` `planOf`, `keysOf`, `estimate` and `domain/cost.rs` take a `TCostFact` per resource | Move to a shared place (`server/cost/`, a `cost` module in Rust); the design gives the facts directly |
| Prices | `price-list.ts`, `adapters/price_list.rs`: credentials, a day's cache, the three problems | None |
| Terraform per service | `infra/terraform-example/main.tf` (49 resources, applied cleanly to the emulator, `validate`s for AWS) | Cut into one block per service, with the design's names and options |
| Apply | `make tf-apply`, `TF_DIR`, `TARGET=aws` (asks first, workspace `aws`) | `TARGET=aws` accepts any `TF_DIR` that has `variable "target"` (today only `terraform-example`) |

## Emulator facts this epic relies on (measured on 1.0.635)
| Fact | Design impact |
|---|---|
| tf-demo's services all apply cleanly with AWS provider **5.x**; **6.x hangs on S3 buckets** | Generated Terraform pins `~> 5.0` |
| A load balancer needs subnets in **2 zones**; RDS and ElastiCache subnet groups too | Every design's VPC has 2 public and 2 private subnets in 2 zones |
| A Lambda function that was called keeps about 18 MB of the emulator's 2 GB after it's deleted | M3's apply tests run on a separate emulator (9397), restarted after |
| A new DynamoDB table shows in the tagging API a few seconds after `CreateTable` | The round-trip test waits for it |
| RDS's managed password (`manage_master_user_password`) works in the emulator | No password is ever written in the Terraform or the design |
| Bucket names must be unique on AWS | As in tf-demo: the account ID is added on AWS only |
| Keys and the CA in `~/.aws/emulator/<port>/` change on every emulator start | The generated provider reads them from files at plan time, as tf-demo does |

## Design
### The design (one JSON document)
```json
{
  "version": 1,
  "name": "shop",
  "region": "us-east-1",
  "components": [
    { "id": "web",   "kind": "instance", "name": "shop-web",   "options": { "instanceType": "t3.micro", "volumeGb": 8, "volumeType": "gp3", "public": true } },
    { "id": "lb",    "kind": "balancer", "name": "shop-lb",    "options": { "scheme": "internet-facing", "port": 80 } },
    { "id": "db",    "kind": "database", "name": "shop-db",    "options": { "engine": "postgres", "instanceClass": "db.t3.micro", "storageGb": 20, "multiAz": false } },
    { "id": "jobs",  "kind": "queue",    "name": "shop-jobs",  "options": { "fifo": false } },
    { "id": "worker","kind": "function", "name": "shop-worker","options": { "runtime": "nodejs22.x", "memoryMb": 128 } }
  ],
  "connections": [
    { "from": "lb",   "to": "web",    "port": 80 },
    { "from": "web",  "to": "db" },
    { "from": "web",  "to": "jobs" },
    { "from": "jobs", "to": "worker" }
  ]
}
```
- `name`: lowercase letters, digits and `-`, 3 to 32 characters. It becomes the `Project` tag, the Terraform folder and every resource name's prefix.
- The VPC (2 public and 2 private subnets in 2 zones, an internet gateway, route tables) is made when a component needs it (an instance, load balancer, database, cache, or a function placed in the VPC), and is never a component. Security groups, IAM roles and policies, subnet groups, listeners, target groups, event source mappings and rule targets are **made from the connections**, never picked.
- Kept in the browser (Zustand `persist`, no secret in it), with **Download** and **Open** of the `.json`. Several designs, listed by name.

### Components (M1 list: what tf-demo already proves)
| Kind | Options | Placed in |
|---|---|---|
| `instance` (EC2) | instance type, volume GB and type, public IP | Public subnet if `public`, else private |
| `balancer` (ALB) | internet-facing or internal, listener port | Public subnets (internal: private) |
| `database` (RDS) | PostgreSQL or MySQL, class, storage GB, Multi-AZ | Private subnets |
| `cache` (ElastiCache) | Valkey or Redis, node type, nodes (1 to 3) | Private subnets |
| `bucket` (S3) | versioning | Outside the VPC |
| `table` (DynamoDB) | partition and sort key, on-demand or provisioned (read, write) | Outside |
| `queue` (SQS) | FIFO, dead-letter queue | Outside |
| `function` (Lambda) | Node.js or Python, memory, in the VPC or not | Private subnets when in the VPC |
| `bus` (EventBridge) | custom bus, a rule's event pattern or schedule | Outside |
| `parameter` (SSM) | name, standard; the value is filled from what it points to (a database's host, a queue's URL) | Outside |
| `secret` (Secrets Manager) | none: the value is set after apply, never in the design | Outside |

Option lists are short, fixed and priced (for instance types: `t3`/`t4g` `micro` to `large`), so every choice has a price key that M2 can find.

### Connections: what each one makes
| From → to | Terraform made | Diagram line |
|---|---|---|
| balancer → instance or function | listener, target group, attachment; the balancer's group let in to the target's | `listener` + `target` |
| instance or function → database or cache | security group rule on the engine's port (5432, 3306, 6379) | `network` (`TCP 5432`) |
| instance or function → instance | security group rule on the target's **App port** (an instance option, default 8080) | `network` (`TCP 8080`) |
| instance or function → balancer | security group rule on its listener port: an internal balancer lets only its callers in (else the VPC); an internet-facing one stays open and names them too | `network` (`TCP 80`) |
| instance or function → queue, table, bucket, bus, parameter, secret | IAM role policy with only the actions needed (send, read and write, get) | none in epic 16; drawn as `uses` |
| queue → function | event source mapping; the function's role may receive and delete | `trigger` |
| bus → queue or function | rule and target; queue policy or Lambda permission | `rule` + `target` |

A connection that the table doesn't have is refused in the form ("A table can't call a function").

**Checks** before Terraform or cost (shown in the form, as Cloudscape errors):
- A balancer needs at least one target.
- Functions are outside the VPC by default. A function in the VPC that uses an outside service (queue, table, bucket…) works in the emulator, but on AWS it needs a NAT gateway or a VPC endpoint, which are **out of scope**: the form warns, and the generated README says so.
- Names unique in the design; at most 30 components (the diagram stays readable).
- A function outside the VPC can't connect to a database, cache, instance or internal balancer.
- No loop of security groups that let each other in (two instances that connect to each other; or through balancers): Terraform refuses one when the rules are written inside the groups. The error names the loop.

### M1: the page
`/designer` ("Architecture designer"), a service in `services.ts` with its own side navigation, `ServiceFrame` layout.
- **Designs** list: name, components, last changed; New, Open `.json`, Delete.
- **A design** with tabs (in the URL, `?view=`): **Design**, **Diagram**, **Cost** (M2), **Terraform** (M3).
- **Design tab:** "Add component" (a service picker with the list above), each component as a Cloudscape container with its form (React Hook Form + Zod), and its connections ("Connects to…", a multi-select limited to the allowed kinds). The region is a select.
- **Diagram tab:** the design turned into `{ nodes, links }` in the browser, then epic 16's layout, preview and **Download .drawio**. A design and its applied stack give the same picture.

No API in M1: everything is in the browser.

### M2: cost of a design
The browser turns each component into the fact epic 16 reads from the emulator (`instance` → `{ kind: "instance", instanceType, platform: "Linux", tenancy: "Shared", running: true, publicIp }`, plus a `volume` fact; a bucket or table is priced at 0 GB stored with its per-use rates), then asks the API to price them.

**API contract** (Next.js and Rust, at parity)

| Method | Path | Body | Answer |
|---|---|---|---|
| POST | `/api/v1/cost/estimate` | `{ region, items: [{ id, name, service, type, fact }] }` | The same shape as `GET /api/v1/tags/cost` (`TTagCost`), with `id` in place of `arn` and no `vpcId` |

- `items`: 1 to 100, IDs unique; `fact` is null (free or unknown kinds) or one of the `TCostFact` kinds with its fields (text: 1 to 64 letters, digits, spaces or `. _ -`; whole numbers with a maximum; booleans); `region` like `us-east-1`. Else `400 VALIDATION_FAILED` with `details.fields.region` or `details.fields.items` (the first problem, "Resource 3: fact.sizeGb must be a whole number from 0 to 1000000"); a body that isn't a JSON object: `details.form`. Both APIs check by hand, so the messages are the same.
- Same prices, rounding, `source`, `problem` (`NO_PRICES`, `ACCESS_DENIED`, `PRICE_LIST_FAILED`) and per-use rates as epic 16. Without credentials, the saved public prices (epic 18 M0). `GET /tags/cost` and this route share the rules and the price cache.
- The page asks again when the design changes (debounced, React Query keyed on the facts), so the total follows the form.
- **Check:** tf-demo written as a design must cost **$70.91**, the same as epic 16 on the applied stack.

### M3: Terraform
Made in the browser from the design (pure TypeScript, like the `.drawio` file, so there is one implementation, not two), shown on the **Terraform** tab with **Download .zip**:
```
shop-terraform.zip
  main.tf          providers, variables, VPC, then one section per component with what its connections make
  outputs.tf       the balancer's DNS name, the database's address, the queue's URL…
  design.json      the design it was made from
  README.md        how to apply and remove it, and what to do after (secret values, function code)
  .gitignore       .terraform/, the state, .build/
```
Each function's placeholder handler (`index.mjs` or `main.py`) is written inline in `main.tf`, in its `archive_file` (as tf-demo does), so the folder has no other files.
- **The same skeleton as tf-demo:** `variable "target"` (`emulator` or `aws`), `project` (the design's name), `region`, `emulator_port`; on the emulator its endpoints, CA and credentials file and path-style S3; `default_tags { Project = <name>, Environment = var.target }`; the bucket gets the account ID on AWS; the RDS password is managed by RDS; provider `hashicorp/aws ~> 5.0`.
- **Apply:** unzip into `infra/design-<name>/` (git-ignored, so a design's state and keys never get committed), then `make tf-apply TF_DIR=design-<name>`; on AWS `make tf-apply TF_DIR=design-<name> TARGET=aws`, which asks first, as today.
- **Makefile:** `tf-aws-check` allows `TF_DIR=terraform-example` and `TF_DIR=design-*` (still not `terraform-my-app`), with a general line on what is billed; Terraform's own plan lists what it will make.
- The console **never runs Terraform**: it writes files. Applying is the user's step.

### M4: templates and "start from a tag"
- **Templates:** "Web app (balancer, instances, PostgreSQL, Valkey)", "Queue worker (queue, function, table)", "Event driven (bus, rules, functions)", tf-demo itself.
- **Start from a tag:** Resources by tag gets "Open as a design": the tagged resources and the links epic 16's diagram already finds become components and connections (what doesn't map is listed and left out).

## Scope
**In scope:** M1 to M4 as above.

**Out of scope**
- A free drawing canvas (drag and drop, resize, arrows): forms plus the automatic layout.
- Services outside the list: ECS and EKS (they don't run in the emulator), OpenSearch, DocumentDB, CloudFront, Route 53, API Gateway, Cognito, NAT gateways and VPC endpoints. Each can be added later, one service at a time, with its Terraform tested on the emulator first.
- Several regions or accounts, several VPCs, peering, VPN.
- Reading or changing Terraform the user already has; importing existing resources (`import` blocks).
- Running `terraform` from the console, or any call to real AWS other than the Price List API.
- Application code: functions get a placeholder handler; instances get no user data beyond what tf-demo has.

## User stories
- **AD-1:** As a solution architect, I pick services from a list, set their options and say which talks to which, without writing Terraform.
- **AD-2 (M1):** I see the design as an architecture diagram while I build it, and download it for draw.io.
- **AD-3 (M1):** I save a design, open it again later, and share it as a `.json` file.
- **AD-4 (M2):** I see what the design would cost a month on AWS, per resource and in total, and it changes when I change an option.
- **AD-5 (M3):** I download Terraform for the design, apply it to the emulator with one command, and to my AWS account with one more variable.
- **AD-6 (M3):** After applying, Resources by tag shows the same resources, diagram and cost as the design.
- **AD-7 (M4):** I start from a template, or from a stack that is already applied.

| Milestone | Stories | Done when |
|---|---|---|
| M1: Design and diagram | AD-1, AD-2, AD-3 | tf-demo can be written as a design, and its diagram has the same boxes and the same 8 links as epic 16's for the applied tf-demo; the `.drawio` passes the skill's validator; a browser test and the design checks pass |
| M2: Cost | AD-4 | Both APIs answer `POST /cost/estimate` byte for byte the same (parity steps added, 0 mismatches); tf-demo as a design costs $70.91; without credentials the page says so |
| M3: Terraform | AD-5, AD-6 | For tf-demo and the 3 templates' designs: `terraform validate` passes with `target = "emulator"` and `"aws"`; each applies with no error on a separate emulator (9397), then plans with no change; Resources by tag on its `Project` lists every expected resource, and its cost equals the design's |
| M4: Templates | AD-7 | Each template opens, prices and applies as in M3; an applied tf-demo opened as a design gives back the same Terraform resources |

## Built (M1)
- **Page** `/designer` (Architecture designer, its own service in the navigation): the designs saved in this browser (name, region, components, problems, last changed), **Create design** (name, region), **Open file** (a design's `.json`, checked against the schema: "Not a design file: name: …"), **Start from the example**, Download and Delete per design.
- **A design** `/designer/view?name=shop` with **Design** and **Diagram** tabs (`&view=diagram`), Download .json and Delete. The Design tab: the name (saved when the field is left; the URL follows) and region, then one container per component with its options (React Hook Form + Zod, saved on every valid change, no Save button), **Connects to** (a checkbox per component it may connect to, saying what each connection makes) and **Reached from**. **Add component** lists the 11 kinds. Problems show on their component; errors are counted at the top.
- **Model** (`features/designer/model/`): the design schema (`design.ts`: kinds, options, the connections table, names), `checks.ts` (unknown or refused connections, duplicate names, a load balancer without a target, a reference to a removed component, a function in the VPC that uses outside services: a warning, since AWS would need a NAT gateway or VPC endpoint), `to-diagram.ts` (design → epic 16's nodes and links, with what the Terraform will make around the components: VPC, subnets, internet gateway, route table, security groups, volumes, listeners, target groups, event source mappings, rules, roles). Removing a component removes its connections and clears parameters that referred to it.
- **Storage:** Zustand `persist` in `localStorage` (`emulator-console-designs`), read after the first render so the server's HTML matches; stored designs that no longer parse are dropped. No secret is ever in a design.
- **Diagram:** epic 16's layout, preview and `.drawio` export, unchanged for Resources by tag (its browser test: 34 of 34). The example (tf-demo as the design `shop`) draws **17 tiles and 8 lines, as the applied tf-demo does**, with the same line labels (`HTTP :80`, `TCP 5432`, `TCP 6379`, `triggers`) and boxes; IAM access is drawn as `sends`, `reads`, `reads and writes`. `shop.drawio` passes the `aws-architecture-diagram` skill's validator.
- **Tests:** browser test 69 of 69 (the example, every option type, invalid and taken names, connections, the load balancer and VPC checks, removing a component, rename, region, reload, download, delete and reopen, a refused file, create, a missing design, 390 px without sideways scroll). Design checks: only the warnings every page has (the 768 px service bar, Open Sans). No API change, so no parity step.

## Built (M2)
- **API:** `POST /api/v1/cost/estimate` in Next.js (`server/tags/estimate.ts`, `estimate-request.ts`, route `app/api/v1/cost/estimate`) and Rust (`http/estimate.rs`, `TagsUseCases::estimate_cost`, mounted at `/cost`). It shares epic 16's rules, Price List client and day's cache: both APIs split their estimate into one step per resource, used by `GET /tags/cost` and by this route. The cost rules stayed in the tags modules (the planned move wasn't needed).
- **Design → resources:** `designResources` (model/to-diagram.ts) gives the diagram's nodes and, for each paid one, its fact; `designToEstimate` sends them all (free ones without a fact, so the page lists them as free), at most 100.
- **Page:** a **Cost** tab (`&view=cost`) with the same report as Resources by tag (now one `CostReport` component for both): the total, monthly charges, prices paid per use, what is free or not priced. It asks again 400 ms after the design stops changing and keeps the last answer meanwhile ("Updating the estimate…"). Resources don't link (they don't exist yet).
- **Checked:** the example (tf-demo as a design) costs **$70.91**, each line equal to epic 16's on the applied tf-demo. Both APIs answer byte for byte the same on 17 bodies (valid, free only, a whole number written 5.0, and each kind of refusal), with prices and without credentials.
- **Tests:** 24 more parity steps: full suite 1725 steps, 0 mismatches (a first run had the 2 known timing mismatches in older EC2 and Lambda steps). 2 more Rust tests (regions, bodies). Browser test 41 of 41 (the total and every line, per-use prices, the free list, a change of option, a price missing from the list, Multi-AZ, an empty design, 390 px); M1's 69 of 69 and epic 16's cost test 33 of 33 still pass. The local price stand-in has only EC2's sample (`t3.micro`): other instance types show "no price" there, and are priced by AWS's real list.

## Built (M3)
- **Generator** (`features/designer/terraform/`): `generate.ts` turns a design into the folder's files, `hcl.ts` writes HCL laid out as `terraform fmt` does (aligned `=`, heredocs, escaped `${`), `zip.ts` writes a store-only zip by hand (CRC-32, UTF-8 names, about 100 lines, no library). Everything runs in the browser; the console never runs Terraform.
- **What a design makes:** tf-demo's skeleton (`target`, `project` = the design's name, `region`, `emulator_port`; the emulator's endpoints and credentials only when `target = "emulator"`; `default_tags`; provider `~> 5.0`, `archive` only with functions). The VPC (10.0.0.0/16, 2 public and 2 private subnets in 2 zones, internet gateway, route table) only when a component needs it. Per component: a security group per instance, balancer, database, cache and in-VPC function, open only to what connects to it; the AMI from the public SSM parameter (arm64 for t4g and m7g); IAM roles with one inline policy per compute component (`aws_iam_policy_document`: send to a queue, read and write a table or bucket, put events, read a parameter or secret; receive from the queue that triggers it), an instance profile when an instance uses services; Lambda target groups with their permission; listener path rules `/<function>` and `/<function>/*` beside the instances' target group; RDS with its password managed by RDS; caches with `ignore_changes = [port]`; dead-letter queues with a redrive policy (5 receives); FIFO targets with a message group; one queue policy per queue that a bus's rules send to; parameters that hold another component's address (load balancer DNS name, database host, `redis://…:6379`, queue URL, names, secret ARN).
- **New checks** (errors, so no Terraform until fixed): a load balancer name over 32 characters, a cache name over 40, `--` in a database or cache name, security groups named `sg-…`, S3's reserved bucket prefixes and suffixes, a dead-letter queue name that another queue has, a function outside the VPC that connects to a database or cache, a sort key equal to the partition key, a parameter without a value, under `/aws` or `/ssm`, with another one's path, or holding a component that has no address.
- **Page:** a **Terraform** tab (`&view=terraform`): **Download .zip** (`<name>-terraform.zip`), the steps with copy buttons (unzip into `infra/design-<name>`, `make tf-apply TF_DIR=design-<name>`, the same with `TARGET=aws AWS_PROFILE=…`, `make tf-destroy`), a link to Resources by tag on `Project=<name>`, and each file's text with a copy button. While the design has errors they are listed with **Edit design**, and nothing can be downloaded. `infra/design-*/` is git-ignored.
- **Checked** on a separate emulator (9397), with tf-demo as a design (`shop`) and 2 more designs that use every option between them (`lab`: an internal and an internet-facing balancer with Lambda targets and path rules, a t4g instance, MySQL Multi-AZ, Redis, a versioned bucket, a provisioned table with a sort key, a FIFO queue with a dead-letter queue triggering an in-VPC function, a secret, a text parameter with `"` and `${`; `mini`: no VPC). `terraform fmt -check` and `validate` pass; `make tf-apply TF_DIR=design-…` made 41, 72 and 17 resources with no error, then planned **no changes**, destroyed everything, and applied again. Resources by tag on each `Project` costs **the same as the design** on both APIs ($70.91, $84.50, $0.40); the only differences are names the emulator gives (volume IDs, the secret's suffix). Not applied to AWS: no AWS account was used.
- **Tests:** browser test 49 of 49 (the steps, the link, the 5 files, the download unzipped and equal to the applied files, a design error that blocks the download and its fix, an empty design, 768 and 390 px without sideways scroll); 22 check cases; M1's 69 of 69 and M2's 41 of 41 still pass. Design checks: only the warnings every page has. No API change, so no parity step.

## Built (M4)
- **Templates** (`model/templates.ts`): **Create design** has a **Start from** list: Empty design, **Web app** (a load balancer on port 80 to 8080, two `t3.small` instances, PostgreSQL, Valkey, the database host and cache URL parameters and a session-key secret the instances read: 8 components, 12 connections), **Queue worker** (a queue with a dead-letter queue triggering a Python function that writes to an on-demand table), **Event driven** (a function puts events on a bus; rules send them to two functions and an audit queue), and the **tf-demo stack**. Each is built for the chosen name: components are `<name>-<part>`, cut so a balancer stays within 32 characters and a cache within 40 (a 32-character name gives no check error). "Start from the example" is the tf-demo template named `shop`, unchanged.
- **API:** `GET /api/v1/tags/design?key=&value=` in Next.js (`server/tags/design.ts`) and Rust (`adapters/aws_design.rs`, `application/design.rs`, `domain/design.rs`): epic 16's diagram, each node with a `fact`, what the designer needs (instance type, state, root volume, instance profile role; balancer type, scheme, DNS name, ports; target group type, port, rule priority; engine, class, storage, address; versioning; table keys and capacity; FIFO, URL, dead-letter queue; runtime, memory, VPC, role; rule pattern; parameter path, type, value; secret name; the Allow statements of a role's inline policies). Only the kinds present are read. The table is in [tagging.md](../../docs/aws-emulator/tagging.md).
- **Open as a design:** Resources by tag has **Open as a design** when a key and one value are chosen. `/designer/from-tag?key=&value=` shows what the stack becomes (`model/from-tag.ts`, in the browser): the design's name (the tag value, `-2` when taken), the counts, **What changed on the way** (notes), errors to fix, the components with their settings and connections, and **Left out** with the reason. **Create design** saves it and opens it. What the design's Terraform makes around components is folded in; connections come from listener, target, trigger, rule and security group links and from each compute role's statements; a parameter holding another component's address refers to it.
- **Round trips kept exact:** connections that give IAM statements follow the order of the role's statements, and a balancer's targets follow their listener rule priorities, so the design's Terraform writes the same policies and priorities back. The generator now tags each parameter `Name = <component name>` (the only kind whose name AWS keeps nowhere else); designs applied with M3's Terraform get that tag in place on their next apply. Terminated instances (EC2 lists them for a while) are left out with the reason; two resources with the same name get a note when one is renamed.
- **Checked** on a separate emulator (9397), with both APIs giving the same design every time: the 3 templates (as `web`, `qw`, `ev`), tf-demo as a design (`shop`) and M3's `lab` and `mini` were each applied (34, 8, 21, 41, 72, 17 resources), planned **no changes**, cost **the same as the design** ($60.00, $0, $0, $70.91, $84.50, $0.40), then opened as a design: **every Terraform block of the regenerated design equals the original's** (43, 18, 34, 52, 87, 29 blocks), then destroyed. The applied **tf-demo** (49 resources, from `infra/terraform-example`) opens as 16 components and 6 connections, 19 resources folded in, its unused `tf-demo-app` and `tf-demo-scheduler` roles left out, and 3 notes (Python 3.12 becomes 3.13; two rules match on more than the source). Its design's Terraform makes 41 of tf-demo's 46 resources, the same types in the same numbers; the 5 others are the scheduler (schedule, role, policy; schedules aren't in the tagging API), the unused role, and the fixed-response `/status` listener rule, which a design doesn't make. Its database and cache are both named `tf-demo`, so the database comes back as `tf-demo-2`, with a note. tf-demo writes its local-deployment host names into its parameters in the emulator, so those stay text values.
- **Tests:** 16 more parity steps (the facts of a table, FIFO and standard queues, a secret, a rule pattern, a parameter, a role; unknown value; refusals; tf-demo held): full suite 1751 steps, 0 mismatches (two other runs had 3 timing mismatches in older EC2, VPC and Lambda steps that read a resource mid-change). Browser test 49 of 49 (each template from Create design, a taken name, the Web app priced and its Terraform, Open as a design from Resources by tag, the name check, a second open as `-2`, Cancel, nothing tagged, no value, no button for all values, 390 px without sideways scroll); M1's 69, M2's 41, M3's 49, epic 16's diagram 34 and cost 33 still pass; 22 check cases. Design checks: only the warnings every page has.

## Built (after M4): instance to instance, instance to balancer
- **Model:** instances have an **App port** (default 8080; designs saved before get it when they load, so none is dropped). Instances and in-VPC functions may connect to an instance (a frontend to its backend) and to a balancer (a frontend to an internal API balancer). `networkPort` gives the port of every network connection; Reached from says `TCP 9000`.
- **Terraform:** the target instance's group lets the callers in on its app port, beside the balancers on their target port; an internal balancer's group lets only its callers in when it has some; an internet-facing one keeps `0.0.0.0/0` and names its callers too, so the connection can be read back. The groups in a rule are sorted (AWS keeps them as a set). Existing designs give the same Terraform (shop byte for byte; lab and mini differ only by the parameters' Name tag).
- **Checks:** the loop of security groups above; a function outside the VPC reaching an instance or internal balancer.
- **Open as a design:** these connections come back from the security group rules, and an instance's app port from the rule (else the port its balancer forwards to).
- **Checked** on a separate emulator (9397) with `duo` (an internet-facing balancer to a frontend on 3000, the frontend to a backend on 9000 and to an internal balancer in front of a second backend, an in-VPC function to the backend and both balancers, a parameter with the internal balancer's DNS name): 33 resources applied, **no changes** on a second plan, the same cost as the design ($68.50), Resources by tag's diagram draws the same 5 `network` lines, and opened as a design **every Terraform block is equal**. Next.js wasn't run on that emulator (your dev server holds the folder's dev mode); the API didn't change, and the Rust API answered.
- **Tests:** browser test 25 of 25 (the App port field, connecting an instance to another and the `TCP 9000` line, the loop error blocking the Terraform, the rule in main.tf); 7 model cases (the checks, the diagram's lines, an old file without App port); M1 to M4's browser tests and the 22 check cases still pass. Design checks: only the warnings every page has.

## Built (for epic 18's labs): Availability Zone, labs above the tabs
- **Model:** instances have an **Availability Zone**: the region's first (`a`) or second (`b`); designs saved before get `a`. The Terraform puts an instance in that zone's public or private subnet; the diagram draws it there. The *Two web servers* template puts web-2 in zone b.
- **Open as a design:** an instance's zone comes from its subnet (only subnets carry one in the tag API), so a stack applied with web-2 in zone b reads back with it there; before, every instance read back in zone a.
- **The tag API** reads an instance whose instance profile is gone (a destroyed stack's terminated instances still name it for a while) with no role, in both APIs, instead of failing with `IAM_NOT_FOUND`.
- **`DesignScreen`** takes a `banner` (epic 18's lab checklist) and links that keep extra query parameters (`lab`, `practical`).

## Built (for epic 18 M4): Auto Scaling, SNS, NAT, CloudFront, Route 53, API Gateway
- **Kinds:** `group` (an Auto Scaling group: instance type, volume, minimum, desired, maximum, a CPU target tracking policy; always in both private subnets), `topic` (SNS, standard or FIFO), `nat` (one NAT gateway, or one in each zone), `cdn` (CloudFront, price class), `dns` (a Route 53 public hosted zone: domain, record name, simple, failover or weighted routing) and `api` (an HTTP API with a throttled `$default` stage). **Add component** lists the edge first (Route 53, CloudFront, API Gateway, load balancer, …) and scrolls within the window.
- **Connections:** balancer → group (forwards; the group registers in the target group and uses its health check), group → what an instance may use, instance/function/group → topic (publishes), topic → queue or function (subscribes), cdn → bucket (with origin access control and a bucket policy for that distribution only) or balancer (origin), dns → cdn or balancer (alias), api → function (invokes).
- **Checks:** desired between minimum and maximum; a FIFO topic only to FIFO queues and no functions; a distribution needs an origin, and an internet-facing balancer as one; a zone's routing policy needs the right number of targets; an API needs a function; one NAT component; distinct domains; a function in the VPC warns only when there's no NAT gateway.
- **Terraform:** endpoints for the new services are added only when a design uses them, so older designs give the same files. The launch template tags the group's volumes too, so a stack's cost matches its design.
- **Readback** (Resources by tag, the diagram, Open as a design, the stack's cost): the tagging API doesn't return Auto Scaling groups, distributions, hosted zones or HTTP APIs, so they're read from their services, as RDS. New links `member`, `subscription`, `origin`, `alias`, `integration`; order is carried in labels, since the diagram sorts links. Deleted NAT gateways (EC2 lists them for a while) are left out. Both APIs read a group's launch template only when the group names it by ID, as designs do; one named by `LaunchTemplateName` reads back without instance type, volume, role or security groups. An HTTP API's routes and integrations are read from their first page only. Details in [tagging.md](../../docs/aws-emulator/tagging.md).
- **Cost:** group free (its instances are priced); topic, Route 53 queries and API requests per use; a FIFO topic and CloudFront unpriced (CloudFront isn't in the regional price files); the hosted zone's $0.50 a month not added.
- **Checked:** see epic 18's Built (M4).

## Built (for epic 18 M5): EFS, Kinesis, KMS
- **Kinds:** `efs` (throughput elastic or bursting; files move to Infrequent Access after 7, 30 or 90 days, or never), `stream` (Kinesis: on-demand, or 1 to 10 provisioned shards; 24 hours to 365 days of retention) and `key` (a customer managed KMS key, rotated yearly or not, with an alias and a Name tag).
- **Connections:** instance or group → efs (mounts: mount targets in both private subnets, and the file system's own security group lets in NFS, TCP 2049, from theirs); instance, function or group → stream (puts records); stream → function (triggers, from the latest record); bucket, queue, table, secret, database, efs or stream → key (encrypts with; a queue's dead-letter queue too). The roles that use encrypted data get `kms:Decrypt` and `kms:GenerateDataKey` on the key; its policy lets SNS, EventBridge or CloudFront use it only when a topic, a bus or a distribution needs to.
- **Checks:** at most one key per component, and the rest of the new kinds' rules.
- **Terraform:** the new endpoints and blocks appear only when a design uses them; older designs give the same files.
- **Readback:** file systems and streams are read from their services (the tagging API misses them); keys pending deletion are dropped; new link kind `encryption`, read from each service's encryption settings; Kinesis triggers and puts as other triggers and access; EFS mounts as `network` links on TCP 2049. Details in [tagging.md](../../docs/aws-emulator/tagging.md).
- **Cost:** a key $1 a month plus requests (a note says the first two rotations add $1 a month each); a file system per GB stored and, with Elastic throughput, per GB read and written; a provisioned stream per shard-hour (and per extended shard-hour past 24 hours) plus PUT payload units; an on-demand stream per stream-hour plus per GB written and retained.
- **Checked:** see epic 18's Built (M5).

## Build plan
1. **Refactor first, no behaviour change:** move the cost rules to `server/cost/` and a Rust `cost` module (before M2). Epic 16's parity steps and browser tests must still pass unchanged. The diagram didn't need moving (see M1).
2. **M1:** the design schema (Zod) and its checks, the store, `/designer` with the Design and Diagram tabs, design → nodes and links. Browser test, design checks.
3. **M2:** `POST /api/v1/cost/estimate` in Next.js, then Rust, then parity steps (with the price stand-in, as epic 16); the Cost tab.
4. **M3:** one Terraform block per component and connection, cut from tf-demo; the zip; the Makefile's `TARGET=aws` check. Every sample design applied on a separate emulator (9397), restarted after the Lambda ones. Never on your emulator unless you ask.
5. Docs: `docs/aws-emulator/designer.md` (or a section in terraform.md), this epic's "Built" sections, the README row.

## Open questions
1. **The zip:** the browser needs to write a `.zip`. Add a small library (`fflate`, about 8 KB, no dependencies) or write a store-only zip by hand (about 80 lines)? **Decided (M3):** by hand, store-only.
2. **Where designs live:** only in the browser plus `.json` files (proposed), or saved by the API in a local folder so they survive clearing the browser?
3. **Where the Terraform goes:** the user unzips it (proposed), or a `make design-unpack FILE=…` target that puts it in `infra/design-<name>/`? **Decided (M3):** the user unzips it; the tab gives the command.
