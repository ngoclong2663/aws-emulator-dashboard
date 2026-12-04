You have covered every domain of the exam. This lesson is about turning knowledge into points: how the exam is scored, how to read a question, the words that decide between two good answers, and how to use this course's two exams to find what's left to study.

## The exam in numbers

| Fact | Value (from the exam guide and exam page) |
|---|---|
| Questions | 65: **50 scored** and **15 unscored** that you can't tell apart |
| Time | 130 minutes, about two minutes per question |
| Types | **Multiple choice** (one right answer of four) and **multiple response** (two or more right answers of five or more) |
| Score | Scaled from 100 to 1,000; **720** passes |
| Scoring | **Compensatory**: you pass on the total, not on each domain. Unanswered questions are wrong, and there is no penalty for guessing |
| Domains | Secure 30 %, Resilient 26 %, High-performing 24 %, Cost-optimized 20 % |

Answer every question. Flag the long ones and come back to them.

## Reading a question

1. **Read the last sentence first.** It holds the qualifier: MOST cost-effective, LEAST operational overhead, MOST secure, fewest changes. That word decides between answers that all *work*.
2. **Underline the constraints** in the scenario: "within minutes", "without managing servers", "existing on-premises Active Directory", "can't change the application", "unpredictable traffic", "once per quarter".
3. **Eliminate** answers that break a constraint, then answers that are wrong for the qualifier. Two options often remain; the qualifier picks one.
4. For multiple response, each correct option must be right **on its own**; don't pick two that solve the same half of the problem.

### What the qualifiers usually mean

| Qualifier | Leans toward |
|---|---|
| LEAST operational overhead | Managed and serverless services (Fargate, Lambda, DynamoDB, Aurora Serverless, Secrets Manager rotation, Control Tower, Firewall Manager); built-in features over custom scripts |
| MOST cost-effective | Right-sizing, Spot for interruptible work, Savings Plans for steady load, S3 lifecycle to colder classes, serverless for idle-heavy workloads, gateway endpoints instead of NAT for S3 and DynamoDB |
| MOST secure | Roles over keys, least privilege, encryption with customer managed keys, private subnets and VPC endpoints, no public access |
| Highly available | Multiple Availability Zones; managed failover (Multi-AZ, Auto Scaling, Route 53 health checks) |
| Disaster recovery with RPO and RTO | The cheapest strategy that meets both numbers: backup and restore, pilot light, warm standby, active-active (unit 15) |
| Fewest changes to the application | Lift-and-shift options: EFS for shared files, RDS for the same engine, Storage Gateway for on-premises apps |

**Trap:** an answer that is technically right but needs custom code (a cron job, a script on an instance, a Lambda that copies data every minute) loses to a built-in feature that does the same thing, whenever the qualifier is about overhead.

**Trap:** "highly available" and "fault tolerant" aren't the same as "disaster recovery". Multi-AZ answers the first two; a second Region answers the third.

## Ten pairs to tell apart

| Often confused | Difference |
|---|---|
| SQS and SNS | Pull queue for one consumer group; push to many subscribers |
| Multi-AZ and read replicas | Availability with automatic failover; read scaling |
| Security group and network ACL | Stateful, allow only, per interface; stateless, allow and deny, per subnet |
| Gateway and interface endpoints | S3 and DynamoDB via route tables, free; most services via ENIs, hourly cost |
| CloudFront and Global Accelerator | Caches HTTP at the edge; static IPs and fast routing for any TCP/UDP |
| EBS, EFS and S3 | Block for one instance in one zone; shared NFS file system; objects over HTTP |
| Secrets Manager and Parameter Store | Rotation and secrets; cheap configuration |
| GuardDuty and Inspector | Threats in behaviour; vulnerabilities in software |
| CloudTrail and Config | Who called which API; what resources look like and whether they comply |
| Savings Plans and Reserved Instances | A commitment in dollars per hour (Compute Savings Plans also cover Fargate and Lambda); a commitment to instance attributes, and only zonal RIs reserve capacity |

## Finishing the course

1. Take a **[practice exam](/course/exam)** in exam mode, timed, without looking anything up. It mixes all four domains, as the real exam does.
2. Open **[Missed questions](/course/missed)** and reread the lesson each wrong answer points to. Look for a pattern: one domain, or one kind of qualifier.
3. Do the **[practical exam](/course/practical)**: design the order system in the designer within 45 minutes and the budget. It checks real requirements on your design: two zones, private servers, a queue with a dead-letter queue, settings in a parameter.
4. Retake a practice exam a few days later. Aim for a comfortable margin before booking the real exam: the passing score of 720 is on a scaled range, not 72 percent of answers, and the real questions will be new to you.

Keep in mind that this course follows AWS's documentation as of its check date. Where it says "older material says", expect some third-party practice questions to still use the old fact.
