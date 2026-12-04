# Epic 18: Architecture course (SAA-C03)

| | |
|---|---|
| **Status** | M0 and M1 built (2026-12-04); M2 to M4 planned |
| **Goal** | A learner prepares for the AWS Certified Solutions Architect – Associate exam (SAA-C03) in the console: short lessons, hands-on steps on the emulator, labs designed in the Architecture designer and graded on what they actually deploy, quizzes, practice exams in the real format, and a practical exam |
| **Depends on** | Architecture designer (Epic 17: designs, checks, cost, Terraform, "Open as a design"), Resources by tag (Epic 16), every service page (Epics 1–14) for the hands-on steps |
| **Background** | [tagging.md](../../docs/aws-emulator/tagging.md), [terraform.md](../../docs/aws-emulator/terraform.md), the per-service notes in [docs/aws-emulator/](../../docs/aws-emulator/) |

## Why
Most exam courses are slides and multiple-choice questions. The exam asks for architecture decisions, which are learned by making them. This console can already turn a design into Terraform, apply it to the emulator for free (or to real AWS), price it with AWS's real prices, and read the applied stack back as a design. A course built on that can grade **what the learner built**, not only what they recognise.

```
Lesson (concept) ─→ Try it (a service page on the emulator) ─→ Quiz
        └─→ Lab: scenario + requirements ─→ design ─→ Terraform ─→ apply (emulator or AWS)
                                                   └─→ "Check my deployed stack": Open as a design → the same requirements
Practice exam (65 questions, 130 min, by domain weight)    Practical exam (a timed capstone lab)
```

## Content rules (read before writing any content)
| Rule | Why |
|---|---|
| **Everything shipped is original**: lessons, questions, explanations, scenarios, diagrams | The repo is public and the course is for anyone. The learner-bought materials in `data/` (a course's slides, marked "strictly for personal use only", and 12 practice tests saved from Udemy) are not licensed for redistribution |
| `data/` is git-ignored and never read by the app | So nobody commits or serves it by accident |
| Bought material is used **only as a private coverage checklist**: which topics the exam touches, how deep, which question styles it uses | Facts and topics are free to teach; another author's wording, examples, diagrams, slide order and questions are not. No lesson follows a slide deck, and no question is a reworded copy of a bought one |
| Sources are the public exam guide, AWS documentation and FAQs, and our measured notes in `docs/aws-emulator/` | Each lesson and question lists its AWS doc links |
| Every lesson and question carries a `checkedOn` date | AWS changes limits and features (SQS now takes 1 MiB messages, measured in [sqs.md](../../docs/aws-emulator/sqs.md)); older courses still say 256 KB |
| **Every unit gets a fact-check pass before review**: each number, limit, default and "X can't do Y", and each question's answer and every `why`, checked against AWS docs and What's New posts, with the source kept in the unit | The first pass on unit 9 (2026-12-04) found 3 claims that bought material and memory both get wrong because AWS changed them: EventBridge targets can use an IAM role (2025), a failed delivery shows in `FailedInvocations` (it isn't silent), and SNS FIFO topics archive messages (2023). It also found 15 missing exam topics |
| No real exam questions, no "dumps" | They break the exam's NDA and are often wrong |
| "Prepares for AWS Certified Solutions Architect – Associate" is fine; nothing suggests AWS endorses it; no AWS logos | Same rule as the rest of the console |
| Say what the emulator doesn't do | Instances never boot and Multi-AZ is only a setting: labs teach design and configuration; failover behaviour is real-AWS-only and marked so |

## What the exam covers, and what the console can show
The exam guide's four domains and their task statements are the course's spine. Every lesson, lab and question is tagged with one or more task statements.

| Domain (weight) | Task statements |
|---|---|
| 1. Design secure architectures (30%) | 1.1 Secure access to AWS resources · 1.2 Secure workloads and applications · 1.3 Data security controls |
| 2. Design resilient architectures (26%) | 2.1 Scalable and loosely coupled architectures · 2.2 Highly available and fault-tolerant architectures |
| 3. Design high-performing architectures (24%) | 3.1 Storage · 3.2 Elastic compute · 3.3 Databases · 3.4 Network architectures · 3.5 Data ingestion and transformation |
| 4. Design cost-optimized architectures (20%) | 4.1 Storage · 4.2 Compute · 4.3 Databases · 4.4 Network architectures |

How often services come up, counted over the 780 bought practice questions (only the counts are kept, as a priority list), and what the console can do with each:

| Tier | Services (share of questions that mention them) | In the course |
|---|---|---|
| **A: in the emulator and the designer** | EC2 47%, S3 38%, Lambda 17%, RDS 14%, VPC 13%, IAM 11%, DynamoDB 11%, EBS 10%, SQS 8%, ELB 8%, EventBridge 5%, ElastiCache 4%, Parameter Store 3%, Secrets Manager 1% | Lessons, Try it, labs graded on the deployed stack, questions |
| **B: worth adding to the designer after measuring the emulator** | Auto Scaling 13%, CloudFront 9%, Route 53 7%, EFS 7%, SNS 6%, API Gateway 5%, Kinesis 5%, KMS 4%, NAT gateway 3% | Lessons and questions first; labs once each is measured and in the designer (M4) |
| **C: theory only** | Containers 10%, Direct Connect and VPN 7%, DataSync, Snow and DMS 7%, Aurora 7%, Glacier 6%, FSx 5%, Storage Gateway 5%, Athena and Glue 5%, Organizations 4%, WAF and Shield 3%, Redshift 3%, Global Accelerator 3%, Transit Gateway 2%, others | Lessons and questions, marked "theory only, no lab" |

## Course outline
Seventeen units, grouped by architecture problem rather than by any other course's order. Each unit has 3 to 6 lessons, a quiz of 10 to 15 questions, and a lab where the console can grade one.

| # | Unit | Main task statements | Try it in the console | Lab |
|---|---|---|---|---|
| 0 | The exam and this course: format (65 questions, 130 minutes, 720 of 1,000 to pass, 15 unscored), the four domains, how to read a question ("MOST cost-effective", "LEAST operational overhead"), answering by elimination, what the emulator is and isn't | – | Home, the designer | – |
| 1 | Global infrastructure and identity: Regions, Availability Zones, edge locations, Local Zones; the shared responsibility model; IAM users, groups, roles, policies and how they're evaluated; STS and assuming roles across accounts; resource-based policies; permissions boundaries; MFA; Organizations and SCPs; Control Tower; IAM Identity Center and federation; Directory Service; Resource Access Manager | 1.1 | IAM pages: the access check | Least privilege (each component's role) |
| 2 | Networks: CIDR, subnets and tiers, route tables, internet gateways, NAT gateway vs NAT instance, bastion hosts, security groups vs network ACLs, gateway and interface endpoints (PrivateLink), peering, Transit Gateway, Site-to-Site VPN, Client VPN, Direct Connect, flow logs, IPv6 and egress-only gateways, data transfer costs | 1.2, 3.4, 4.4 | VPC page: topology, subnet types, rules | A private database behind a public tier |
| 3 | Compute: instance families and sizes, purchasing options (On-Demand, Savings Plans, Reserved, Spot, Dedicated Hosts and Instances, Capacity Reservations), placement groups, ENIs, Elastic IPs, Elastic Fabric Adapter and HPC, hibernation, user data, AWS Batch, Outposts, Wavelength, Compute Optimizer | 3.2, 4.2 | EC2 page: launch, launch templates | Right-size and price a fleet |
| 4 | Block, file and hybrid storage: EBS volume types (SSD and HDD), snapshots and Data Lifecycle Manager, Multi-Attach, AMIs, instance store, EFS and its classes, FSx (Windows File Server, Lustre, NetApp ONTAP, OpenZFS), Storage Gateway (S3 File, Volume, Tape) | 3.1, 4.1 | EC2 page: volumes | – |
| 5 | Scaling and high availability: vertical vs horizontal, Application, Network and Gateway Load Balancers, health checks, cross-zone, sticky sessions, TLS and SNI, connection draining; Auto Scaling groups, launch templates, scaling policies (target tracking, step, scheduled, predictive), lifecycle hooks, warm pools; AWS Auto Scaling; Elastic Beanstalk | 2.2, 3.2 | Load balancer pages | A web tier across two zones |
| 6 | Relational databases and caching: RDS Multi-AZ vs read replicas, storage autoscaling, backups and point-in-time restore, RDS Proxy, IAM database authentication; Aurora (replicas, Serverless, Global Database, cloning); ElastiCache (Redis OSS and Valkey vs Memcached, caching patterns) | 2.2, 3.3, 4.3 | RDS and ElastiCache pages | A cache in front of a database |
| 7 | NoSQL and choosing a database: DynamoDB keys, capacity modes, DAX, streams, global tables, TTL, backups; DocumentDB, Neptune, Keyspaces, Timestream; which database for which access pattern | 3.3, 4.3 | DynamoDB page: query, scan, PartiQL | On-demand vs provisioned, priced |
| 8 | Object storage: S3 classes and Glacier retrieval options, lifecycle rules, versioning, replication (CRR, SRR), encryption (SSE-S3, SSE-KMS, SSE-C, client-side), bucket policies, Block Public Access, presigned URLs, access points, Object Lock and Glacier Vault Lock, MFA Delete, event notifications, performance (multipart, Transfer Acceleration, byte-range fetches), Requester Pays, Storage Lens | 1.3, 3.1, 4.1 | S3 pages | A versioned bucket an app may use |
| 9 | Decoupling: SQS (visibility, long polling, FIFO, dead letters), SNS fan-out, EventBridge, Kinesis Data Streams and Firehose, Amazon MQ, AppFlow | 2.1, 3.5 | SQS and EventBridge pages: send, receive, redrive, match | A queue worker that never loses an order |
| 10 | Serverless and containers: Lambda (concurrency, limits, in a VPC), API Gateway (endpoint types, throttling, caching), Step Functions, Cognito user and identity pools, ECS, EKS, Fargate, ECR, ECS and EKS Anywhere, EKS Distro, App Runner, Amplify, Device Farm, Serverless Application Repository | 2.1, 3.2 | Lambda page: deploy, call, read the log | An event-driven backend |
| 11 | DNS and the edge: Route 53 records, alias vs CNAME, routing policies (simple, weighted, latency, failover, geolocation, geoproximity, IP-based, multivalue), health checks, Resolver endpoints for hybrid DNS; CloudFront (origins, origin access control, signed URLs and cookies, price classes, CloudFront Functions and Lambda@Edge); Global Accelerator | 2.2, 3.4 | – (theory only until M4) | – |
| 12 | Security and encryption: KMS (key types, key policies, multi-Region keys), CloudHSM, Parameter Store vs Secrets Manager, ACM, WAF, Shield, Firewall Manager, Network Firewall, GuardDuty, Inspector, Macie, Detective, Security Hub, Artifact | 1.2, 1.3 | Parameter Store and Secrets Manager pages | No secret in code |
| 13 | Monitoring, governance and cost: CloudWatch (metrics, alarms, logs, agent), CloudTrail, Config, X-Ray, Health Dashboard, Systems Manager, CloudFormation, Service Catalog, Proton, License Manager, Managed Grafana and Prometheus; Cost Explorer, Budgets, Cost and Usage Report, cost allocation tags, consolidated billing; the Well-Architected Framework and Tool | 1.2, 2.2, 4.x | Resources by tag: cost | The cheapest design that still passes |
| 14 | Data, analytics and ML at exam depth: Athena, Glue, Lake Formation, Redshift and Spectrum, EMR, OpenSearch, Amazon Quick (formerly QuickSight), MSK, Data Exchange, Data Pipeline, Kinesis Video Streams; Comprehend, Lex, Polly, Rekognition, SageMaker AI, Textract, Transcribe, Translate | 3.5 | – (theory only) | – |
| 15 | Migration and disaster recovery: RPO and RTO, backup and restore, pilot light, warm standby, active-active; AWS Backup; DMS and Schema Conversion; Application Discovery Service, Application Migration Service, VMware Cloud on AWS; Snow Family, DataSync, Transfer Family | 2.2 | – (theory only) | – |
| 16 | Patterns and final review: classic architectures end to end (a stateless web app made highly available, a stateful one, a serverless website, a microservice backend), caching at each layer, blocking traffic at each layer, then the practice exams and the practical exam | all | The designer | The practical exam |

About 70 lessons, 200 quiz questions, 10 labs, 3 practice exams (195 more questions) and 1 practical exam.

### How coverage was checked (2026-12-04)
| Against | Result |
|---|---|
| The exam guide's [in-scope services](https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/saa-03-in-scope-services.html) and every task statement's "Knowledge of" list | Every in-scope service and knowledge item is in a unit. The list has changed since many courses were made: **Amazon Quick replaced QuickSight**, **Trusted Advisor is no longer listed**, and **Personalize is out of scope** (it's still in older material) |
| The bought course's table of contents (private checklist) | Every topic is in a unit. What it adds beyond the exam guide (SES, Pinpoint, Instance Scheduler) is left out, because the exam guide doesn't list it |
| Topics counted over the 780 bought questions | Every topic asked more than twice is in a unit. Most-asked after EC2 and S3: Lambda, Auto Scaling, ALB, CloudFront, SQS, Route 53, EFS, ECS, disaster recovery (RPO and RTO), Direct Connect, Storage Gateway, API Gateway |

**To keep it checked (M3):** `course.json` will hold the in-scope list with its date, and the build will fail if a service on it isn't in any lesson's `services`. When AWS updates the list, the test shows what to write.

## Content format
Content lives in the repo, is reviewed like code, and is checked with zod when the app is built (`features/course/model/schema.ts`): a mistake in a lesson or a question fails `make build`, with the file it's in.

```
web/src/features/course/content/saa-c03/
  course.json                  the exam, its domains and task statements, the outline of all 17 units
  units/09-decoupling/         <NN>-<slug>: a written unit (the slug is its URL: /course/decoupling)
    unit.json                  title, summary, task statements, and each lesson's metadata in order
                               (id, title, minutes, tasks, services, refs, checkedOn)
    sqs.md, sns.md, …          the lessons: plain Markdown (GitHub flavour), one file per lesson ID
    quiz.json                  the unit's questions
  exams/practice-1.json …      practice exam questions, not shared with the quizzes (M3)
```

The app bundles these files when it's built (`import.meta.glob`, with a Turbopack rule that loads `*.md?raw` as text), so nothing is read from disk while it runs and the container image needs no extra files. Lesson metadata is in `unit.json` rather than in frontmatter, so no YAML parser is needed. Unit and lesson names that are pages of their own (`results`, `exam`, `practical`; `quiz`, `lab`) are refused.

**Try it** is a fenced block in a lesson, with JSON:
````
```tryit
{ "title": "A dead-letter queue, then a redrive", "href": "/sqs",
  "steps": ["Create a queue…", { "text": "In a shell…", "code": "aws events create-event-bus …" }],
  "note": "What the emulator shows, or doesn't" }
```
````
It renders as a box with the steps, a copy button on each command, and **Open the page**. Commands use the AWS CLI where the console can't create something (EventBridge rules, queue policies).

**Question:**
```json
{
  "id": "q-09-007",
  "domain": 2, "task": "2.1", "services": ["SQS", "Lambda"],
  "type": "single",
  "stem": "…scenario… Which solution meets these requirements with the LEAST operational overhead?",
  "explanation": "What the question is really about, in one or two sentences",
  "options": [
    { "text": "…", "correct": true,  "why": "…" },
    { "text": "…", "correct": false, "why": "…" }
  ],
  "refs": ["https://docs.aws.amazon.com/…"],
  "checkedOn": "2026-12-04"
}
```
`type: "multi"` adds `"pick": 2` (or 3), as the exam says "Select TWO". Every option has a `why`, the wrong ones most of all. The page shows them in the test format: the `explanation`, then **CORRECT:** "*option*" is the correct answer, *why*, then **INCORRECT:** "*option*" is incorrect, *why*, for each wrong option, then **References**.

**Lab:**
```json
{
  "id": "lab-09-queue-worker",
  "tasks": ["2.1"],
  "scenario": "…",
  "start": "blank",
  "requirements": [
    { "text": "Orders wait in a queue, so a slow worker never loses one", "check": { "has": "queue" } },
    { "text": "A failed order is kept for inspection", "check": { "option": ["queue", "deadLetter", true] } },
    { "text": "A function processes the queue", "check": { "connected": ["queue", "function"] } },
    { "text": "The design has no problems", "check": { "noProblems": true } },
    { "text": "Costs at most $5 a month", "check": { "costAtMost": 5 } }
  ],
  "solution": { "…a design…": "" }
}
```
Checks are a small fixed vocabulary run on a `TDesign`: `has`, `count`, `option`, `connected`, `notConnected`, `noProblems` (epic 17's `checkDesign`), `costAtMost`. The same checks run on **the deployed stack**: `GET /api/v1/tags/design?key=Project&value=<name>`, turned into a design by `tagToDesign` (epic 17 M4). So no new API: the course needs no Rust change.

## The learner's side
| Page | What it does |
|---|---|
| `/course` | Units with progress, the next step, exam readiness by domain |
| `/course/<unit>/<lesson>` | The lesson; **Try it** steps open the right console page; Next |
| `/course/<unit>/quiz` | A **test page** (below) with the unit's questions |
| `/designer?lab=<id>` | The designer with the lab's scenario and its requirements as a live checklist; **Check my deployed stack** after `make tf-apply TF_DIR=design-<name>` |
| `/course/exam` | Practice exams and past attempts |
| `/course/exam/<attempt>` | A practice exam on the **test page**: 65 questions. Optional **exam mode**: 130 minutes, no Submit or explanation until the end |
| `/course/results/<attempt>` | **Review the result**: correct ÷ total, by domain, then every question with the learner's answer, the right one and the explanation. Filters: all, wrong only, unanswered. Links to the lesson for each wrong question |
| `/course/practical` | The practical exam: a timed scenario, graded on the deployed stack |

**The test page** (the user's choice, 2026-12-04: the layout of the practice tests they use):
- Every question on one page, in a new random order each time, numbered "Question 1", "Question 2"…
- A bar that stays at the top: **Score** as correct ÷ total questions (`41 / 65`), **Correct**, **Incorrect**. No scaled score and no pass mark (the user's choice, 2026-12-04).
- Each question: radio buttons (one answer) or checkboxes ("Select TWO"), and **Submit**. Submit marks every right option green and each wrong pick red, and updates the bar. Submitting again replaces the earlier answer.
- **View explanation** on each question opens a dialog with the explanation in the test format (above).
- In the console's own look (Cloudscape tokens and the `components/console/` primitives), not the dark theme of the pages it's modelled on.

- **Practice exams follow the exam's weights**: 65 questions = 19 secure, 17 resilient, 16 high-performing, 13 cost-optimized. All 65 count (the real exam has 15 unscored ones it doesn't name).
- **The score** is correct ÷ total. Each attempt is kept, with its answers, so it can be reviewed later.
- **Missed questions** come back in a review deck until answered right twice.
- **Progress** (lessons done, quiz and exam attempts, labs passed) stays in the browser (Zustand `persist`, as designs do). No accounts in this epic.
- **Navigation**: "Course" next to "Architecture designer" in `services.ts`.

## Emulator facts this epic relies on (measured on 1.0.635)
| Fact | Course impact |
|---|---|
| SQS, EventBridge, SNS and Lambda really deliver (about 1 s); dead-letter redrive works | Unit 9 and 10's Try it steps show real behaviour, not only settings |
| Instances never boot; Multi-AZ, failover and scaling are settings | Labs grade design and configuration; behaviour lessons say "on real AWS" |
| A stack applied from a design reads back exactly (epic 17 M4: every Terraform block equal) | "Check my deployed stack" is trustworthy |
| Cost needs AWS credentials (`pricing:GetProducts`) today | M0 adds a credential-free price file, so `costAtMost` and every Cost tab work for every learner |
| A called Lambda function keeps about 18 MB of the emulator's 2 GB | Labs with functions say so; restarting the emulator frees it |

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: Prices without AWS credentials** | **Yes, first** (decided 2026-12-04) | See below. Learners have no AWS credentials; without prices, the cost-optimized domain (20%) and every `costAtMost` check fall away |
| **M1: Course shell, one full unit, the quiz** | **Yes** | Content format and zod checks, `/course` pages, lessons with Try it, practice-mode quizzes, progress. Content: unit 0 and **unit 9 (Decoupling)**, where the emulator really delivers messages and runs functions. **Built** (below) |
| **M2: Labs graded on the deployed stack** | **Yes** | The check vocabulary, `/designer?lab=`, **Check my deployed stack**, the practical exam engine. Labs for units 2, 5, 6, 9, 12 |
| **M3: All Tier A and C content, exam mode** | **Yes** | Units 1 to 16 (lessons and quizzes), exam mode, practice exam 1, missed-question deck |
| **M4: Tier B in the designer** | Maybe | Measure Auto Scaling, SNS, NAT gateway, CloudFront, Route 53, API Gateway on the emulator; add what works to the designer with labs; practice exams 2 and 3 |

The code is the smaller part. Writing about 70 lessons and 395 questions is the larger part, and each unit needs a review by someone who knows AWS before it ships.

### M0: prices without AWS credentials
Today both APIs price with `GetProducts`, which needs signed requests, so a learner without an AWS account sees no prices. AWS also publishes its prices as **public files** that need no account: `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/<region>/index.csv`.

| Part | What |
|---|---|
| `make prices` | Streams those files for the 14 designer regions and the services the cost rules price (EC2 with EBS, ELB, RDS, ElastiCache, S3, DynamoDB, Lambda, SQS, EventBridge, Secrets Manager, VPC for IPv4 and NAT), line by line, never keeping a whole file (EC2's us-east-1 file is about 485 MB). It keeps only the products the cost rules look up, with the **same filters** as `GetProducts`, and writes `prices/<region>.json` with the date |
| The snapshot is committed | 21 MB for the 14 regions (1 to 2 MB each, one product per line; about 1.8 MB compressed, as git stores it), so a fresh clone has prices with no download and no account. `make prices` refreshes it (a maintainer's job, say monthly) |
| Both APIs | With credentials: AWS's Price List API, as today. Without: the snapshot, no longer `NO_CREDENTIALS`. Next.js and Rust read the same files; parity steps cover both sources |
| The Cost tabs | Say where the prices come from: "AWS Price List API" or "AWS public price list, saved 2026-12-04" |
| Checked | Every product the snapshot holds equals what `GetProducts` returns for the same filters (once, with credentials, if the user provides them), and tf-demo costs the same $70.91 from the snapshot |

`make prices` downloads from AWS's public site: no account and no credentials, but it is a call to AWS, so it's run only with the user's OK.

## Built (M0)
- **`make prices`** (`scripts/prices.py`, Python standard library only) streams AWS's public price CSVs for 11 services and the 14 designer regions, keeps every product matching the fixed part of a cost rule's filters, and writes `prices/<region>.json`: per product its SKU, usage type, the fields the rules filter on, and the first on-demand term's tiers. `REGIONS="…"` for some. Measured on 2026-12-04: about 4,000 EC2, 1,800 RDS and 250 ElastiCache products per region; 21 MB in all.
- **Both APIs** (`server/tags/saved-prices.ts` and `savedPrice` in `cost-rules.ts`; `adapters/saved_prices.rs`, a `SavedPriceFiles` port, and `saved_price` in `domain/cost.rs`): AWS's Price List API with credentials; the saved file without them, or when AWS refuses or can't be reached (the refusal is still reported); `NO_PRICES` when a region has neither. The answers add `source: "saved"` and `savedOn`. `PRICES_DIR` points elsewhere; `make backend` and `make console` mount `prices/` at `/prices`. A region name is checked before it becomes a file name.
- **The Cost tabs** say "from AWS's public price list saved on 2026-12-04", or, after a refusal, "Saved prices from … are shown instead".
- **Checked:**
  - Without credentials, both APIs give tf-demo's **$70.91**, line for line as the applied stack (epic 16).
  - 216 items (12 instance types × Linux/Windows × shared/dedicated, 7 volume types, 3 balancer types, NAT, Elastic IP, 7 DB classes × 3 engines × Single/Multi-AZ × 3 storage types, 7 cache node types × 3 engines, S3, DynamoDB both modes, Lambda x86 and Arm, SQS both types, EventBridge, Secrets Manager): Next.js and Rust give identical answers from the saved prices, and the same as the Price List path (the stand-in serving AWS's price files) for every product both price. Linux rates match AWS's published ones (t3.micro $0.0104, m7i.large $0.1008, t4g.micro $0.0084). The 16 lines without a price are Graviton instances with Windows or dedicated tenancy, which AWS doesn't sell.
  - The test stand-in's EC2 file turned out to be the emulator's sample (dedicated priced as shared, Windows at exactly twice Linux); the saved file has AWS's real prices (t3.micro Windows $0.0196, dedicated Linux $0.011).
  - Rust unit tests for the picker and the region check; parity steps for the source, `savedOn`, and a region without a saved file.

## Built (M1)
- **Pages** (`app/(console)/course/`, `features/course/`): `/course` (the next step, readiness by domain from the latest answer to each question, all 17 units with lessons done and the best quiz, past attempts), `/course/<unit>` (task statements, contents, status), `/course/<unit>/<lesson>` (the lesson, its sources with the date checked, the unit's lessons with ticks, **Mark as done and continue**), `/course/<unit>/quiz` (the test page) and `/course/results/<attempt>`. "Course" is in the navigation next to the designer.
- **The test page**: every question at once in a new random order, a score bar that stays at the top on wider screens (Score `7 / 12`, Correct, Incorrect), radio buttons or checkboxes with "(Select TWO.)", **Submit** (enabled once the right number is ticked) that marks right options green and a wrong pick red, submitting again replaces the answer, **View explanation** in a dialog in the test format, **Start over** and **Finish and review**. A reload continues the same attempt, in the same order.
- **Results**: Score, Correct, Incorrect, Unanswered; correct ÷ total by domain; every question with the learner's picks marked and the explanation inline; filters All, Wrong only, Unanswered; **Read again** links to the lesson. An attempt's ID starts with its question set's (`unit-decoupling.3f9a…`), so the server sends only those questions; the answers stay in the browser.
- **Progress** (`store/course-store.ts`, Zustand `persist`, key `emulator-console-course`): lessons done and up to 100 attempts, each with its order and answers. Scores are computed from the current answer key, so a corrected question rescores old attempts. What doesn't parse is dropped.
- **Content**: unit 0, *The exam and this course* (3 lessons: the format and scoring, checked against the exam guide on 2026-12-04; reading a question; this course and the emulator, with the shell setup) and a 5-question quiz on reading qualifiers; unit 9, *Decoupling* (6 lessons and 12 questions, from the fact-checked draft).
- **Checked:**
  - Both Try it boxes were run on a fresh emulator: the SQS one (two receives, then the third poll returns nothing and the message is in the dead-letter queue; redrive) and the EventBridge one, with the lesson's own commands (the rule matches, the delivery fails and the rule's target shows `refused`, the policy command fixes it, and the next event arrives).
  - All 47 reference links answer 200.
  - A browser test (62 checks): navigation, lesson ticks, Try it boxes, answering right and wrong, resubmitting, Select TWO, the dialog, the same attempt after a reload, the results and its filters, the course page's scores, a new attempt after finishing, no sideways scroll at 390 px.
  - Next 16 keeps the previous page mounted (hidden) after a client navigation, so tests count only visible elements.
- **In the emulator, Lambda event source mappings don't deliver**, so the SQS lesson marks that part "on AWS only".

## Scope
**In:** SAA-C03 only; English; original content; self-study in the browser.
**Out (for now):** accounts, teachers and classes, certificates of completion, other exams (Developer, SysOps), videos, translations.

## User stories
| As a learner I want to… | So that… |
|---|---|
| read a short lesson, then try it on a real console page | I see what the words mean |
| answer a unit's quiz and read why each wrong answer is wrong | I learn the traps, not only the answer |
| get a scenario and design it myself, with the requirements ticking as I go | I practise the decisions the exam asks about |
| apply my design and have the course check what I deployed | I know I can build it, not only draw it |
| take a timed practice exam in the real format and see my score by domain | I know what to study next and when I'm ready |
| see what my design would cost on AWS, next to a cheaper one | I learn the cost-optimized domain with real numbers |

## Build plan
0. M0: `make prices`, the snapshot, both APIs reading it, the Cost tabs saying their source.
1. Unit 0 and unit 9 content, reviewed (M1's content).
2. Content loader and zod schemas, `/course` pages, quiz in practice mode, progress store.
3. Lab checks, `/designer?lab=`, Check my deployed stack; labs for units 2, 5, 6, 9, 12; the practical exam.
4. The other units, one at a time, each reviewed; exam mode and practice exam 1.
5. Measure Tier B on the emulator; designer components and labs for what works; practice exams 2 and 3.

## Open questions
- Who reviews each unit after its fact-check pass? (Someone who knows AWS well; the author can't be the only reviewer.)
- ~~Markdown or MDX?~~ Plain Markdown with ```tryit blocks (M1): no MDX compiler, and content stays data that the build checks. Diagrams can be a ```diagram block later.
