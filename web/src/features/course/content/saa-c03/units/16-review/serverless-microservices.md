Two more architectures come up again and again: the **serverless website**, where AWS runs every server, and the **microservice backend**, where independent services talk through APIs and messages. Both answer "LEAST operational overhead" questions, and both use the decoupling services of unit 9.

## The serverless website

```
Browser ─> Route 53 ─> CloudFront ─┬─> S3 bucket (HTML, JS, images; private, origin access control)
                                   └─> /api/* ─> API Gateway ─> Lambda ─> DynamoDB
                      Cognito user pool (sign-in, tokens checked by API Gateway)
```

| Part | Role | Watch for |
|---|---|---|
| **S3** | Stores the static site | Keep the bucket private and let CloudFront read it through an **origin access control**. S3 static website hosting serves HTTP only, so HTTPS on a custom domain needs CloudFront |
| **CloudFront** | HTTPS with an ACM certificate (us-east-1), caching, one domain for site and API | A second behaviour sends `/api/*` to API Gateway |
| **API Gateway** | REST or HTTP API, throttling, authorizers, caching (REST) | HTTP APIs are cheaper and simpler; REST APIs add usage plans and API keys, request validation, caching and WAF |
| **Lambda** | Business logic, scales per request | Timeout up to 30 minutes (older material says 15); API Gateway's own integration timeout is shorter (29 seconds by default for REST, adjustable upward for Regional and private APIs) |
| **DynamoDB** | Data, on-demand capacity, no servers | Design keys for the access patterns |
| **Cognito** | User sign-up and sign-in; a user pool authorizer on the API | Identity pools when the browser must call AWS services directly |

**Amplify Hosting** packages the same idea (build, host, CDN, custom domain) for frontend teams that want a managed pipeline.

**Trap:** "host a static website with HTTPS on a custom domain, with the LEAST operational overhead" is S3 plus CloudFront (or Amplify Hosting). EC2 with a web server works but has servers to run.

## The microservice backend

A monolith is split into services (orders, payments, inventory, notifications), each owned by one team, deployed on its own and keeping its own data.

| Concern | Choices |
|---|---|
| Running the services | **ECS on Fargate** (no servers to manage), ECS or EKS on EC2 (more control, cheaper at steady scale), or Lambda for small event-driven services |
| Synchronous calls from clients | One **ALB** with **path-based routing** (`/orders/*` to the orders service), or **API Gateway** in front |
| Asynchronous work | **SQS** queue per consumer; **SNS** topic or **EventBridge** bus to fan out one event to many services |
| Workflows across services | **Step Functions**, with retries and compensating steps for failures |
| Data | Each service its own store: DynamoDB, an Aurora database, a cache |
| Images | **ECR** |
| Tracing a request across services | **X-Ray** |

### Synchronous or asynchronous?

| | Synchronous (HTTP call) | Asynchronous (queue or event) |
|---|---|---|
| Caller waits | Yes | No: it gets an acknowledgement |
| A slow or failed service | Slows or fails the caller | Messages wait until it recovers |
| Spikes | Hit every service at once | Absorbed by the queue |
| Use for | Reads the user needs now | Orders, emails, reports, anything that may finish a little later |

**Trap:** "orders must never be lost when the processing service is down, and the website must stay responsive during spikes" is a queue between them: **SQS**, with a dead-letter queue for orders that keep failing. A direct HTTP call from the web tier to the service, however well scaled, loses requests when the service is down.

**Trap:** "one order event must reach the payment, inventory and email services, each at its own pace" is **fan-out**: an SNS topic (or EventBridge rule) delivering to one SQS queue per service. One queue shared by three services would give each message to only one of them.

## The worker pattern in the practical exam

The [practical exam](/course/practical) combines this lesson with the first: web servers in two zones behind a load balancer accept orders and put them on a queue, a function triggered by the queue writes them to a table, and a dead-letter queue keeps orders that fail. The web servers never write to the table themselves, and they find the queue's URL in a parameter rather than in their code. Each requirement is one sentence of this unit.

## Choosing compute, one more time

| Requirement | Pick |
|---|---|
| Short event-driven tasks, spiky traffic, no servers | Lambda |
| Containers without managing servers | Fargate (ECS or EKS) |
| Kubernetes is required, or already used on premises | EKS (EKS Anywhere on premises) |
| Full control of the OS, special hardware, steady heavy load | EC2 with Savings Plans |
| Long batch jobs, interruptible | AWS Batch or EC2 Spot |
