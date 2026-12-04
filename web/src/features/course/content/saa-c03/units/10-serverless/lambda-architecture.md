A function rarely runs alone. This lesson covers how it reaches private resources, how it's exposed, where its settings live, and the newer Lambda options you may meet.

## Lambda in a VPC

By default a function runs in a VPC that AWS manages: it can reach the internet and public AWS endpoints, but not your private resources. To reach an RDS database or an ElastiCache cluster in private subnets, **attach the function to your VPC**: choose subnets (in two or more AZs, so the function keeps running when one zone fails) and a security group.

- Lambda creates **Hyperplane ENIs** in those subnets, shared by the function's environments. The execution role needs permission to manage them (the `AWSLambdaVPCAccessExecutionRole` managed policy).
- A function attached to a VPC **has no public IP, even in a public subnet**. To reach the internet, put it in private subnets whose route goes through a **NAT gateway**.
- To reach AWS services (S3, DynamoDB, SQS, Secrets Manager) without the internet, add **VPC endpoints** (unit 2). That's cheaper than sending that traffic through a NAT gateway.
- The database's security group allows the function's security group, as for any client.

**Trap:** "the function in the VPC can reach the database but its calls to an external API time out" means it has no route to the internet: add a NAT gateway route to its private subnets. Moving it to a public subnet doesn't help.

**Many functions, one relational database:** each environment opens its own connections, and a burst can exhaust the database's limit. **RDS Proxy** pools and shares connections (unit 6). Reserved concurrency caps the number of environments.

## Exposing a function over HTTP

| Front door | Choose it for |
|---|---|
| **API Gateway** | A managed API: authentication, throttling per client, API keys, caching, request validation (next lesson) |
| **Function URL** | A single function with its own HTTPS address (`https://<id>.lambda-url.<region>.on.aws`), authenticated with IAM or open. Simplest webhooks and internal tools |
| **ALB** with a Lambda target | Functions behind the same load balancer as servers or containers, routed by path or host |

## Settings, secrets and shared code

- **Environment variables** hold configuration (4 KB in all), encrypted at rest with KMS.
- Secrets belong in **Secrets Manager** or **Parameter Store** (unit 12), read at startup and cached; the execution role grants access. Putting a password in an environment variable in plain text is the wrong answer.
- **Layers** share libraries or a runtime between functions, up to 5 per function.
- **Versions** freeze code and settings; an **alias** (`prod`) points to a version and can **shift traffic** between two versions by weight, for canary releases.

## Permissions both ways

| Policy | Answers |
|---|---|
| **Execution role** | What the function may do: read the bucket, write the table, write its logs |
| **Resource-based policy** | Who may call the function: S3, SNS, EventBridge or another account (`lambda:InvokeFunction`) |

Unit 9's EventBridge Try it showed the same idea with a queue's policy: without permission to deliver, the rule matches and nothing arrives. A function's resource-based policy works the same way.

## Events and results

Asynchronous calls retry, then send the event to an on-failure **destination** or a dead-letter queue. Destinations also report successes and include the result; a dead-letter queue keeps only failed events. Unit 9's *Choosing* lesson has the comparison, and its SQS lesson the settings for a queue that triggers a function.

## Lambda at the edge

**Lambda@Edge** and **CloudFront Functions** run code in CloudFront's locations, close to users, to rewrite requests, add headers or check tokens. Unit 11 compares them.

## Newer options

- **Lambda Managed Instances** (2025) run functions on EC2 instances in your account that Lambda manages, so EC2 pricing and Savings Plans apply, for steady high-volume work.
- **Lambda durable functions** (2025) let one function run a multi-step workflow with checkpoints, and pause for up to a year without compute charges while it waits.
- In 2026 AWS started calling the classic functions **Lambda Event Functions**, beside newer kinds (Web Functions, MicroVMs). They are the functions this unit describes.

The exam guide predates these. Where a question asks for a long-running, multi-step workflow coordinated by AWS, **Step Functions** remains the expected answer (lesson 4).

## When Lambda isn't the answer

- Work that runs longer than the timeout, needs a GPU, or uses more than 10 GB of memory.
- A steady, heavy load around the clock, where containers or instances cost less.
- Software that must keep long-lived connections or local state between requests.
- Code in a language or with native dependencies that are easier to ship as a container: Lambda takes container images too, up to 10 GB.
