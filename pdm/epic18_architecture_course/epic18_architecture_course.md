# Epic 18: Architecture course (SAA-C03)

| | |
|---|---|
| **Status** | M0 to M5 built (2026-12-04) |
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
| **B: worth adding to the designer after measuring the emulator** | Auto Scaling 13%, CloudFront 9%, Route 53 7%, EFS 7%, SNS 6%, API Gateway 5%, Kinesis 5%, KMS 4%, NAT gateway 3% | Measured on the emulator (M4, M5). All nine are in the designer with labs: Auto Scaling, SNS, NAT gateway, CloudFront, Route 53 and API Gateway (M4); EFS, Kinesis and KMS (M5) |
| **C: theory only** | Containers 10%, Direct Connect and VPN 7%, DataSync, Snow and DMS 7%, Aurora 7%, Glacier 6%, FSx 5%, Storage Gateway 5%, Athena and Glue 5%, Organizations 4%, WAF and Shield 3%, Redshift 3%, Global Accelerator 3%, Transit Gateway 2%, others | Lessons and questions, marked "theory only, no lab" |

## Course outline
Seventeen units, grouped by architecture problem rather than by any other course's order. Each unit has 3 to 6 lessons, a quiz of 10 to 15 questions, and a lab where the console can grade one.

| # | Unit | Main task statements | Try it in the console | Lab |
|---|---|---|---|---|
| 0 | The exam and this course: format (65 questions, 130 minutes, 720 of 1,000 to pass, 15 unscored), the four domains, how to read a question ("MOST cost-effective", "LEAST operational overhead"), answering by elimination, what the emulator is and isn't | – | Home, the designer | – |
| 1 | Global infrastructure and identity: Regions, Availability Zones, edge locations, Local Zones; the shared responsibility model; IAM users, groups, roles, policies and how they're evaluated; STS and assuming roles across accounts; resource-based policies; permissions boundaries; MFA; Organizations and SCPs; Control Tower; IAM Identity Center and federation; Directory Service; Resource Access Manager | 1.1 | IAM pages: the access check | Least privilege (each component's role) |
| 2 | Networks: CIDR, subnets and tiers, route tables, internet gateways, NAT gateway vs NAT instance, bastion hosts, security groups vs network ACLs, gateway and interface endpoints (PrivateLink), peering, Transit Gateway, Site-to-Site VPN, Client VPN, Direct Connect, flow logs, IPv6 and egress-only gateways, data transfer costs | 1.2, 3.4, 4.4 | VPC page: topology, subnet types, rules | A private database behind a public tier; private servers that still reach the internet (M4) |
| 3 | Compute: instance families and sizes, purchasing options (On-Demand, Savings Plans, Reserved, Spot, Dedicated Hosts and Instances, Capacity Reservations), placement groups, ENIs, Elastic IPs, Elastic Fabric Adapter and HPC, hibernation, user data, AWS Batch, Outposts, Wavelength, Compute Optimizer | 3.2, 4.2 | EC2 page: launch, launch templates | Right-size a fleet that was sized by guesswork (M5) |
| 4 | Block, file and hybrid storage: EBS volume types (SSD and HDD), snapshots and Data Lifecycle Manager, Multi-Attach, AMIs, instance store, EFS and its classes, FSx (Windows File Server, Lustre, NetApp ONTAP, OpenZFS), Storage Gateway (S3 File, Volume, Tape) | 3.1, 4.1 | EC2 page: volumes | Uploads that every server can see (EFS, M5) |
| 5 | Scaling and high availability: vertical vs horizontal, Application, Network and Gateway Load Balancers, health checks, cross-zone, sticky sessions, TLS and SNI, connection draining; Auto Scaling groups, launch templates, scaling policies (target tracking, step, scheduled, predictive), lifecycle hooks, warm pools; AWS Auto Scaling; Elastic Beanstalk | 2.2, 3.2 | Load balancer pages | A web tier across two zones; a web tier that heals and grows by itself (M4) |
| 6 | Relational databases and caching: RDS Multi-AZ vs read replicas, storage autoscaling, backups and point-in-time restore, RDS Proxy, IAM database authentication; Aurora (replicas, Serverless, Global Database, cloning); ElastiCache (Redis OSS and Valkey vs Memcached, caching patterns) | 2.2, 3.3, 4.3 | RDS and ElastiCache pages | A cache in front of a database |
| 7 | NoSQL and choosing a database: DynamoDB keys, capacity modes, DAX, streams, global tables, TTL, backups; DocumentDB, Neptune, Keyspaces, Timestream; which database for which access pattern | 3.3, 4.3 | DynamoDB page: query, scan, PartiQL | A table with a steady load, priced both ways (M5) |
| 8 | Object storage: S3 classes and Glacier retrieval options, lifecycle rules, versioning, replication (CRR, SRR), encryption (SSE-S3, SSE-KMS, SSE-C, client-side), bucket policies, Block Public Access, presigned URLs, access points, Object Lock and Glacier Vault Lock, MFA Delete, event notifications, performance (multipart, Transfer Acceleration, byte-range fetches), Requester Pays, Storage Lens | 1.3, 3.1, 4.1 | S3 pages | Documents encrypted with a key you control (KMS, M5) |
| 9 | Decoupling: SQS (visibility, long polling, FIFO, dead letters), SNS fan-out, EventBridge, Kinesis Data Streams and Firehose, Amazon MQ, AppFlow | 2.1, 3.5 | SQS and EventBridge pages: send, receive, redrive, match | A queue worker that never loses an order; one order event, three teams (M4); a clickstream several teams can replay (Kinesis, M5) |
| 10 | Serverless and containers: Lambda (concurrency, limits, in a VPC), API Gateway (endpoint types, throttling, caching), Step Functions, Cognito user and identity pools, ECS, EKS, Fargate, ECR, ECS and EKS Anywhere, EKS Distro, App Runner, Amplify, Device Farm, Serverless Application Repository | 2.1, 3.2 | Lambda page: deploy, call, read the log | An API that costs nothing when idle (M4) |
| 11 | DNS and the edge: Route 53 records, alias vs CNAME, routing policies (simple, weighted, latency, failover, geolocation, geoproximity, IP-based, multivalue), health checks, Resolver endpoints for hybrid DNS; CloudFront (origins, origin access control, signed URLs and cookies, price classes, CloudFront Functions and Lambda@Edge); Global Accelerator | 2.2, 3.4 | The designer | A static site served from the edge (M4) |
| 12 | Security and encryption: KMS (key types, key policies, multi-Region keys), CloudHSM, Parameter Store vs Secrets Manager, ACM, WAF, Shield, Firewall Manager, Network Firewall, GuardDuty, Inspector, Macie, Detective, Security Hub, Artifact | 1.2, 1.3 | Parameter Store and Secrets Manager pages | No secret in code |
| 13 | Monitoring, governance and cost: CloudWatch (metrics, alarms, logs, agent), CloudTrail, Config, X-Ray, Health Dashboard, Systems Manager, CloudFormation, Service Catalog, Proton, License Manager, Managed Grafana and Prometheus; Cost Explorer, Budgets, Cost and Usage Report, cost allocation tags, consolidated billing; the Well-Architected Framework and Tool | 1.2, 2.2, 4.x | Resources by tag: cost | A test copy at a fraction of the price (M5) |
| 14 | Data, analytics and ML at exam depth: Athena, Glue, Lake Formation, Redshift and Spectrum, EMR, OpenSearch, Amazon Quick (formerly QuickSight), MSK, Data Exchange, Data Pipeline, Kinesis Video Streams; Comprehend, Lex, Polly, Rekognition, SageMaker AI, Textract, Transcribe, Translate | 3.5 | – (theory only) | – |
| 15 | Migration and disaster recovery: RPO and RTO, backup and restore, pilot light, warm standby, active-active; AWS Backup; DMS and Schema Conversion; Application Discovery Service, Application Migration Service, VMware Cloud on AWS; Snow Family, DataSync, Transfer Family | 2.2 | – (theory only) | – |
| 16 | Patterns and final review: classic architectures end to end (a stateless web app made highly available, a stateful one, a serverless website, a microservice backend), caching at each layer, blocking traffic at each layer, then the practice exams and the practical exam | all | The designer | The practical exam |

About 70 lessons, 200 quiz questions, 10 labs, 3 practice exams (195 more questions) and 1 practical exam. Built: 94 lessons, 238 quiz questions, 17 labs, 3 practice exams and 1 practical exam.

### How coverage was checked (2026-12-04)
| Against | Result |
|---|---|
| The exam guide's [in-scope services](https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/saa-03-in-scope-services.html) and every task statement's "Knowledge of" list | Every in-scope service and knowledge item is in a unit. The list has changed since many courses were made: **Amazon Quick replaced QuickSight**, **Trusted Advisor is no longer listed**, and **Personalize is out of scope** (it's still in older material) |
| The bought course's table of contents (private checklist) | Every topic is in a unit. What it adds beyond the exam guide (SES, Pinpoint, Instance Scheduler) is left out, because the exam guide doesn't list it |
| Topics counted over the 780 bought questions | Every topic asked more than twice is in a unit. Most-asked after EC2 and S3: Lambda, Auto Scaling, ALB, CloudFront, SQS, Route 53, EFS, ECS, disaster recovery (RPO and RTO), Direct Connect, Storage Gateway, API Gateway |

**To keep it checked (M3):** `course.json` holds the in-scope list (`inScope`: each service's name as the page gives it, its category, and the shorter names lessons use, `aka`) with its source and date. Once all 17 units are written, the build fails if a service on it isn't in any lesson's `services`. When AWS updates the list, update `inScope` and the build shows what to write.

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
  labs/queue-worker.json …     the labs, one file per lab ID (M2); a lab names its unit, which needn't be written yet
  exams/practice-1.json …      a practice exam: its own questions, not shared with the quizzes (M3)
```

The app bundles these files when it's built (`import.meta.glob`, with a Turbopack rule that loads `*.md?raw` as text), so nothing is read from disk while it runs and the container image needs no extra files. Lesson metadata is in `unit.json` rather than in frontmatter, so no YAML parser is needed. Unit and lesson names that are pages of their own (`results`, `exam`, `practical`, `labs`; `quiz`, `lab`) are refused.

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

**Practice exam** (`exams/<id>.json`, `examSchema`; M3): `{ "id": "practice-1", "title": "Practice exam 1", "questions": [ … ], "checkedOn": "…" }`. Questions are written like quiz questions, with IDs `q-p1-001` … and `lesson` as `"<unit slug>/<lesson ID>"`, since an exam question can point to any unit. The build checks that it has exactly the exam's 65 questions, split by the domains' weights (largest remainder: 19, 17, 16, 13), that no ID is used twice anywhere, and that each `lesson` is written.

**Lab** (`model/lab.ts`; M2):
```json
{
  "id": "queue-worker",              "unit": 9,   "title": "A queue worker that never loses an order",
  "tasks": ["2.1", "3.5"],           "minutes": 30,   "region": "us-east-1",
  "scenario": "Markdown: the situation, as an exam question would set it",
  "requirements": [
    { "text": "The web tier hands each order to a queue instead of processing it.",
      "check": { "connected": { "from": { "kind": "instance" }, "to": { "kind": "queue" }, "each": true } } },
    { "text": "An order that keeps failing is kept for inspection, not lost.",
      "check": { "option": { "kind": "queue", "is": { "deadLetter": true } } },
      "hint": "Shown under a requirement that isn't met (not in a practical exam)" },
    { "text": "It costs at most $40 a month…", "check": { "costAtMost": 40 } }
  ],
  "solution": { "notes": "Markdown, shown once the design passes", "design": { "…a TDesign…": "" } },
  "practical": { "minutes": 45 },
  "refs": ["https://docs.aws.amazon.com/…"],
  "checkedOn": "2026-12-04"
}
```
`id` is at most 27 characters, so its designs (`lab-<id>`, `exam-<id>`) fit the designer's 32. `practical` makes it a practical exam. A **selector** is `{ "kind": …, "where": { option: value } }`. The **checks**, run on a `TDesign`:

| Check | Passes when |
|---|---|
| `has: selector` | at least one such component |
| `count: selector + min/max` | that many |
| `option: selector + is` | every such component (at least one) has these options |
| `connected: {from, to, each?}` | one `from` connects to a `to`; with `each`, every `from` does |
| `notConnected: {from, to}` | no `from` connects to a `to` |
| `refersTo: {from, to}` | a parameter holds the address of a `to` |
| `zones: selector + min` | such components are in at least `min` Availability Zones (instances: their `zone`) |
| `noProblems: true` | the designer finds no error (epic 17's `checkDesign`) |
| `costAtMost: n` | the design costs at most `n` US dollars a month, priced like its Cost tab (saved prices without credentials); "Not known yet" while it's priced |

The build checks every lab: its schema, that the options a selector names exist for that kind, that its unit is in the outline, that the region is us-east-1 (below), and that **the solution passes every requirement** except the cost, which needs prices (the browser test prices every solution). The same checks run on **the deployed stack**: `GET /api/v1/tags/design?key=Project&value=<design>`, turned into a design by `tagToDesign` (epic 17 M4).

## The learner's side
| Page | What it does |
|---|---|
| `/course` | Units with progress, the next step, exam readiness by domain |
| `/course/<unit>/<lesson>` | The lesson; **Try it** steps open the right console page; Next |
| `/course/<unit>/quiz` | A **test page** (below) with the unit's questions |
| `/course/labs/<id>` | A lab: the scenario, the requirements, how it's checked, the status (design passed, deployed stack passed), **Start the lab** / **Continue** / **Start over**, and the solution once the design passed |
| `/designer/view?name=lab-<id>&lab=<id>` | The designer with the lab's requirements above the tabs, ticked as the design changes; **Check my deployed stack** after `make tf-apply TF_DIR=design-lab-<id>` |
| `/course/exam` | Practice exams (best score, attempts) and every attempt with its mode |
| `/course/exam/<id>` | A practice exam on the **test page**: **Start in exam mode** (130 minutes, picks saved as they're made, no Submit, no marks, no explanations and no domain or service tags until the end; the time running out finishes it, even away from the page) or **Start in practice mode** (as a quiz). A reload continues the attempt |
| `/course/missed` | The missed-question deck by quiz and practice exam: how many, how many are one right answer from leaving; **Practise these** |
| `/course/missed/<set>` | The test page with that set's missed questions, in practice mode |
| `/course/results/<attempt>` | **Review the result**: correct ÷ total, by domain, then every question with the learner's answer, the right one and the explanation. Filters: all, wrong only, unanswered. Links to the lesson for each wrong question |
| `/course/practical` | The practical exam: a timed scenario in the designer (`&practical=<attempt>`), graded at the end on the design, then on the deployed stack |

**The test page** (the user's choice, 2026-12-04: the layout of the practice tests they use):
- Every question on one page, in a new random order each time, numbered "Question 1", "Question 2"…
- A bar that stays at the top: **Score** as correct ÷ total questions (`41 / 65`), **Correct**, **Incorrect**. No scaled score and no pass mark (the user's choice, 2026-12-04).
- Each question: radio buttons (one answer) or checkboxes ("Select TWO"), and **Submit**. Submit marks every right option green and each wrong pick red, and updates the bar. Submitting again replaces the earlier answer.
- **View explanation** on each question opens a dialog with the explanation in the test format (above).
- In the console's own look (Cloudscape tokens and the `components/console/` primitives), not the dark theme of the pages it's modelled on.

- **Practice exams follow the exam's weights**: 65 questions = 19 secure, 17 resilient, 16 high-performing, 13 cost-optimized. All 65 count (the real exam has 15 unscored ones it doesn't name).
- **The score** is correct ÷ total. Each attempt is kept, with its answers, so it can be reviewed later.
- **Missed questions** come back in a review deck until answered right in two later attempts. In practice mode the first answer submitted counts (submitting again after seeing the mark doesn't clear a miss); in exam mode, the final answer of a finished attempt.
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
| The console reads tagged resources in the emulator's region only (us-east-1 unless started with another) | Labs are in us-east-1, or Check my deployed stack would find nothing; the build refuses another region |
| A destroyed stack's instances are still listed (terminated) for a while, naming an instance profile that no longer exists | Both APIs read such an instance with no role instead of failing; `tagToDesign` leaves it out, so the stack reads as nothing deployed |

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: Prices without AWS credentials** | **Yes, first** (decided 2026-12-04) | See below. Learners have no AWS credentials; without prices, the cost-optimized domain (20%) and every `costAtMost` check fall away |
| **M1: Course shell, one full unit, the quiz** | **Yes** | Content format and zod checks, `/course` pages, lessons with Try it, practice-mode quizzes, progress. Content: unit 0 and **unit 9 (Decoupling)**, where the emulator really delivers messages and runs functions. **Built** (below) |
| **M2: Labs graded on the deployed stack** | **Yes** | The check vocabulary, `/designer?lab=`, **Check my deployed stack**, the practical exam engine. Labs for units 2, 5, 6, 9, 12. **Built** (below) |
| **M3: All Tier A and C content, exam mode** | **Yes** | Units 1 to 16 (lessons and quizzes), exam mode, practice exam 1, missed-question deck. **Built** (below) |
| **M4: Tier B in the designer** | **Yes** | Measure Auto Scaling, SNS, NAT gateway, CloudFront, Route 53, API Gateway on the emulator; add what works to the designer with labs; practice exams 2 and 3. **Built** (below) |
| **M5: The rest of Tier B, labs for every unit that can have one** | **Yes** (decided 2026-12-04) | EFS, Kinesis and KMS in the designer; labs for units 3, 4, 7, 8 and 13, and Kinesis in unit 9. **Built** (below) |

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

## Built (M2)
- **Labs** (`content/saa-c03/labs/*.json`, `model/lab.ts`): the format and checks above. Six labs, each with a scenario, requirements with hints, a solution design and notes, and sources (all 18 links answer 200):

  | Lab | Unit | Requirements | Solution |
  |---|---|---|---|
  | A private database behind a public tier | 2 | 7 | $47/month |
  | A web tier that survives the loss of a zone | 5 | 10 (`zones`, Multi-AZ) | $71 |
  | A cache in front of a busy database | 6 | 8 (no single-node cache) | $67 |
  | A queue worker that never loses an order | 9 | 9 (from the M1 draft) | $32 |
  | Settings and secrets out of the code | 12 | 9 (`refersTo` a database) | $48 |
  | Practical exam: an order system that scales and survives a zone | 16 | 14, 45 minutes | $40 |

  The budgets (`costAtMost`) are the solution's price from the saved prices plus some headroom: $40 to $80.
- **The lab page** `/course/labs/<id>`: the scenario, the requirements, how it's checked (`make tf-apply TF_DIR=design-lab-<id>`), the status; **Start the lab** creates an empty design `lab-<id>` in the lab's region and opens it; **Start over** (with a confirmation) empties it and keeps what passed; the solution once the design passed, with **Open the solution as a design** (`sol-<id>`, with the requirements above it; it doesn't count as passing). A practical lab's page goes to `/course/practical`.
- **The designer with a lab** (`?lab=<id>`, `LabDesignScreen` around `DesignScreen`, which gained a `banner` and keeps `lab` and `practical` in its links): the requirements above the tabs, ticked live, with a hint under each one not met; the cost check says "Pricing…" until the estimate arrives. **Check my deployed stack** reads the stack back and adds a **Deployed** column; a stack with nothing running says how to apply it. The first time the design passes, and the first time the deployed stack does, are recorded. The designer is sent the lab without its solution.
- **The practical exam** `/course/practical`: the scenario and requirements, **Start the exam** (a new attempt with an empty design `exam-<id>`), **Resume**, and the attempts with their scores. In the designer, the clock counts down and nothing is ticked; **Finish and grade** (or the time running out, even away from the page: opening the attempt grades it) grades the design once; then **Check my deployed stack** grades what was applied, and a later check replaces that score. The solution shows once an attempt is graded.
- **Progress**: `labs` (when the design and the deployed stack first passed) and up to 20 practical attempts, in the same store. The course page has a Labs table with each lab's status and the practical's best score; a unit's page lists its labs.
- **The designer** (epic 17) gained an Availability Zone option on instances (first or second zone; `zone` in designs, older ones get `a`), so the zone lab grades real placement, and an instance read back from a stack takes its subnet's zone.
- **Checked:**
  - Every lab's solution was applied with `make tf-apply TF_DIR=design-lab-<id>` to a fresh emulator, read back through the tag API and graded: all non-cost requirements pass for all six. This found that instances read back always in zone a (fixed: the zone is the subnet's).
  - In the browser (64 + 20 checks): the Labs table, a unit's lab row, the lab page, Start, live ticks, the pass recorded, nothing deployed, the solution shown and opened, Start over, the practical (hidden ticks, the clock, Finish and grade 14/14, the time running out away from the page, a new attempt), the course page's statuses, no sideways scroll at 390 px; and **Check my deployed stack** on an applied lab (every row Met in the Deployed column, the pass recorded) and on an applied practical (a half design graded 8/14, then the deployed stack 14/14).
  - After a destroy, the tag API failed (`IAM_NOT_FOUND`) on the terminated instance's deleted profile; both APIs now read it with no role, with identical answers, and `make parity` stays at 0 mismatches.

## Built (M3)
- **Content**: every unit is written. 17 units, 94 lessons (about 71,000 words), 238 quiz questions (14 or 15 per unit, two or three "Select TWO" each, the correct option spread over A to D), 17 Try it boxes, and **Practice exam 1**: 65 questions of its own, 19/17/16/13 by domain, covering all 14 task statements, 7 of them "Select TWO".
- **How it was written and checked**:
  - Each unit was written from AWS docs, FAQs and What's New posts fetched on 2026-12-04, never from `data/`.
  - A second reader then fact-checked every unit: each dated or "newer" claim, each number, and each question's answer and every `why`.
  - The second read changed about 30 things. Examples:
    - NLB mutual TLS is from November 2026, not earlier.
    - CloudTrail Lake has been closed to new customers since May 2026, so Athena over the trail's bucket is today's answer.
    - A gp3 question was reworded so its answer holds under both the old (16,000 IOPS) and new (80,000) limits.
    - A review question no longer needs CloudFront VPC origins, which came after the exam guide.
  - All 660 source links answer 200.
  - Practice exam 1 had its own second read. It confirmed every price on AWS's price list (us-east-1, November 2026) and fixed one explanation's price tiers. It also replaced a question that nearly repeated another one (SQS into Lambda with a capped partner API) with a new one on Lambda memory and CPU.
- **Teaching what changed**: where AWS changed after the exam guide, a lesson teaches both answers: what the exam most likely expects, and what's true now. Examples:
  - Lambda's maximum timeout is 30 minutes (older material: 15).
  - S3 objects can be 50 TB.
  - gp3 volumes go to 64 TiB and 80,000 IOPS.
  - Snow devices are no longer offered to new customers.
  - Application Discovery Service, Migration Hub, App Runner, Proton and Data Pipeline are closed to new customers or out of support.
  - QuickSight is now AWS Quick.

  A question that depends on a post-guide change says so in its stem.
- **Coverage**: `course.json` holds the exam guide's 118 in-scope services; every one is in some lesson's `services`, and the build fails if one goes missing.
- **Exam mode, practice exams and the deck**: the pages and rules above (`/course/exam`, `/course/exam/<id>`, `/course/missed`, `/course/missed/<set>`). Attempts gained a mode, an end time and the first answers (`first`); up to 200 attempts are kept. In exam mode the question cards hide the domain, task and services, which would hint at the answer. The course page shows the missed count and links to the exams; the course's navigation has Units, Practice exams, Missed questions and Practical exam, and the sidebar now highlights only the closest link.
- **Lessons** keep prose to 65ch (tables use the full width), which also fixed a line-length warning on M1's lessons.
- **Checked:**
  - Try it CLI steps were run on a fresh emulator: ElastiCache Multi-AZ and `test-failover` (roles swap), the RDS read replica, the EBS volume (it needs `aws ec2 wait volume-available` before attaching: added), the S3 gateway endpoint (the emulator adds the prefix-list route: the lesson says so now), S3 delete markers (measured: the note says so), the Lambda throttle at reserved concurrency 0, the Parameter Store public parameter, and tagged resources.
  - Every bold label in a Try it step exists in the console's code.
  - All 151 course pages render.
  - Browser tests: the practice exam in both modes, saving as you pick, a reload, Finish with unanswered questions, time running out away from the page, the deck (a miss, right once, right twice, cleared), the first answer counting in practice mode, the course page, no sideways scroll at 390 px (85 checks); M1's course and quiz test (63) and M2's labs test (64) still pass.

## Built (M4)
- **Measured** on a separate emulator (9397) with one Terraform stack of the nine Tier B services: Auto Scaling, SNS, NAT gateway, CloudFront, Route 53, API Gateway (HTTP API), EFS, Kinesis and KMS all apply (37 resources), plan clean and destroy. The notes are in `docs/aws-emulator/` (`autoscaling.md`, `sns.md`, `cloudfront.md`, `route53.md`, `apigateway.md`, `efs.md`, `kinesis.md`, `kms.md`, and a NAT section in `vpc.md`). Highlights: an Auto Scaling group replaces an instance terminated by hand; SNS delivers to SQS and honours filter policies; an HTTP API really runs its Lambda function; CloudFront serves a private bucket through origin access control, caches and invalidates; Route 53 keeps zones and records but answers no DNS queries.
- **Designer** (epic 17): six new kinds, `group`, `topic`, `nat`, `cdn`, `dns` and `api`, with their fields, connections, checks, diagram, Terraform, cost and readback ("Open as a design"). EFS, Kinesis and KMS work in the emulator but stay lessons only: the M4 list names six.
- **Labs** (11 in all): *A web tier that heals and grows by itself* (unit 5), *One order event, three teams* (unit 9), *A static site served from the edge* (unit 11), *Private servers that still reach the internet* (unit 2), *An API that costs nothing when idle* (unit 10). A new check, `atLeast` (a number option of at least a value), grades the group's minimum and maximum. Every solution passes its requirements and the designer's checks; the priced ones cost $40 and $89, under their budgets. Lessons that said "theory only" now point to the labs (Route 53), or say what the emulator does (EFS, Kinesis).
- **Practice exams 2 and 3**: 65 questions each, 19/17/16/13 by domain, all 14 task statements, 7 "Select TWO", the correct option spread over A to D, every reference answering 200. Each was written from AWS pages fetched on 2026-12-04 and fact-checked; a word-overlap pass against practice exam 1, the other exam and every quiz then replaced 19 questions of exam 3 that tested a fact already asked.
- **Prices:** `make prices` keeps SNS, API Gateway and Route 53 too (`scripts/prices.py --merge` adds services to the saved files without downloading the others again).
- **Checked:**
  - Two designs with every new kind (*edge*, 15 components, and *dual*, 8) applied on 9397: 64 and 39 resources, no changes on a second plan, and opened as a design every Terraform block equal (74/74, 47/47). Each stack costs what its design does (*edge* $128.63, *dual* $105.09).
  - Browser test of the new kinds (84 checks): the menu, fields, connections, the checks' errors, the diagram's lines, the Terraform blocks, the Cost tab, no sideways scroll at 390 px. It found the **Add component** menu running off the top of the window at 900 px (its height cap had replaced the menu's own): fixed. The older designer, course, lab and exam browser tests still pass, apart from three checks that expected old numbers (6 labs; the price stand-in's unpriced t3.large).
  - `make check`; design checks show only the warnings every page has.
- **The Rust API** reads the same: resources, diagram, design facts and cost for the new kinds, with new parity steps for both stacks, the estimate of each new kind and three refusals. `make parity` 1,823 steps, 0 mismatches (both stacks' four responses byte-identical); `make backend-check` and `make backend-test` pass.

## Built (M5)
- **Measured** on 9397 with a probe stack (27 resources, plan clean): a customer managed KMS key really encrypts (disabled, it makes SQS, DynamoDB and Secrets Manager refuse, as S3 in M4); S3, SQS, DynamoDB, Secrets Manager, RDS, EFS and Kinesis all report the key they use; EFS file systems, mount targets and their security groups, lifecycle and throughput read back; Kinesis streams take and return records and reshard. The Lambda trigger on a stream is listed but delivers nothing (as SQS triggers). The tagging API returns keys (even destroyed ones, while pending deletion) but not file systems or streams.
- **Designer** (epic 17): three new kinds, `efs`, `stream` and `key`. Notes in `docs/aws-emulator/efs.md`, `kinesis.md`, `kms.md`.
- **Labs** (17 in all): *Right-size a fleet that was sized by guesswork* (unit 3), *Uploads that every server can see* (unit 4, EFS), *A table with a steady load, priced both ways* (unit 7), *Documents encrypted with a key you control* (unit 8, KMS), *A clickstream several teams can replay* (unit 9, Kinesis), *A test copy at a fraction of the price* (unit 13). Every unit with something to build now has a lab; units 0, 1, 14 and 15 stay without one. Each solution passes its requirements and the designer's checks, within its budget ($55, $40, $1.38, $1, $69, $47). The lessons on EFS, Kinesis and KMS say what the emulator does and point to the labs.
- **Prices:** `make prices` keeps EFS, Kinesis and KMS too (4, 8 and 2 products a region).
- **Checked:**
  - Two designs with every new kind and connection (*vault*: a group and an instance mounting an encrypted file system, a bucket, queue, table, secret and database encrypted with one key, a topic and a bus sending to the encrypted queue, a distribution reading the encrypted bucket; *clicks*: a provisioned stream with 200 hours' retention and an on-demand one, producers and triggers) applied on 9397: no changes on a second plan, every Terraform block equal when opened as a design (63/63, 48/48), and each stack costs what its design does ($33.30, $89.53). M4's designs give byte-identical files.
  - The Rust API reads the same: `make parity` 1,819 steps, 0 mismatches; fmt, clippy and tests clean. (One older parity step, `net database untouched`, now waits for a new database to leave `creating`: Next.js got fast enough to read during that half second.)
  - Browser tests: the new kinds (93 checks), Resources by tag (12), M4's kinds (84), connections (25), Terraform (49), the exams (85), the labs (64); every lab page renders. `make check`; design checks show only the known warnings (and lab titles wrapping to three lines at 390 px).
- **Known limits, fixed by epic 19 M0** (both APIs): the key filter called DescribeKey for every tagged key, so one failing call failed the listing (now only a not-found key is dropped); an error reading a queue's or table's encryption failed the diagram (now ignored, as a bucket's was); an on-demand stream's design fact showed the 4 shards the emulator gives it (now 0).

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
3. Lab checks, `/designer?lab=`, Check my deployed stack; labs for units 2, 5, 6, 9, 12; the practical exam (M2, built).
4. The other units, exam mode, practice exam 1 and the missed-question deck (M3, built; each unit still awaits a review by someone who knows AWS).
5. Measure Tier B on the emulator; designer components and labs for what works; practice exams 2 and 3 (M4, built).
6. EFS, Kinesis and KMS in the designer; labs for units 3, 4, 7, 8, 9 and 13 (M5, built).

## Open questions
- Who reviews each unit after its fact-check pass? (Someone who knows AWS well; the author can't be the only reviewer.)
- ~~Markdown or MDX?~~ Plain Markdown with ```tryit blocks (M1): no MDX compiler, and content stays data that the build checks. Diagrams can be a ```diagram block later.
