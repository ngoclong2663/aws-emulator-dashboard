Two services that serverless designs lean on: **Step Functions** coordinates the steps of a workflow, and **Cognito** signs users in and hands them credentials.

## AWS Step Functions

A **state machine** describes a workflow as states in JSON (Amazon States Language), drawn and edited in a visual designer. Step Functions runs it, keeps track of where each execution is, and records every step.

| State | Does |
|---|---|
| Task | Calls a service: a Lambda function, or any of 200+ AWS services directly (DynamoDB, SQS, SNS, ECS, Batch, Glue, Bedrock…) |
| Choice | Branches on the data |
| Parallel | Runs branches at the same time |
| Map | Runs the same steps for each item of a list. **Distributed Map** runs up to 10,000 child workflows in parallel over items in S3 |
| Wait | Waits for a time or until a date |
| Succeed, Fail, Pass | End or shape the data |

Each Task can **retry** with backoff and **catch** errors to a fallback state, so error handling lives in the workflow, not in every function.

### Standard or Express

| | Standard | Express |
|---|---|---|
| Longest run | **1 year** | **5 minutes** |
| Execution | Exactly once | At least once (asynchronous) or at most once (synchronous) |
| Billed | Per state transition | Per execution and its duration and memory |
| History | Kept and shown for 90 days | In CloudWatch Logs, if turned on |
| Wait for a callback (`.waitForTaskToken`) or a job (`.sync`) | Yes | No |
| Fits | Orders, approvals, long jobs, anything with a human or a long wait | High-volume, short event processing: IoT data, streaming transforms, many small API workflows |

**Wait for a callback:** a Task can pass a **task token** to another system (an SQS message, an email to a person) and pause until something calls back with that token. That's how a workflow waits for a human approval for days without running, or paying for, anything.

**Trap:** "coordinate several Lambda functions, with retries and error handling, and a manual approval step" is Step Functions Standard. Chaining functions that call each other directly is the tightly coupled answer, and a function waiting for an approval would hit its timeout.

**Step Functions or a queue?** A queue (unit 9) decouples two components and buffers work. Step Functions orchestrates a sequence: what happens next, depending on the result. Many designs use both: Step Functions sends work to a queue and waits for the result with a task token.

A state's input and output are limited to 256 KiB; pass larger data as an S3 location.

## Amazon Cognito

Cognito has two parts that are often used together, and which the exam asks you to tell apart.

| | User pools | Identity pools |
|---|---|---|
| Answers | **Who is this user?** (authentication) | **What AWS resources may this user use?** (AWS credentials) |
| Gives | Tokens (ID, access, refresh), as JWTs | **Temporary AWS credentials** from STS, mapped to IAM roles |
| Users | A user directory with sign-up, sign-in, MFA, password policies, or users federated from Google, Apple, Facebook, Amazon, SAML or OIDC providers | Users signed in with a user pool or another identity provider, and **guest (unauthenticated) users** |
| Typical use | Sign in to your app; protect an API Gateway API or an ALB with the tokens | Let a mobile app upload straight to S3 or write to DynamoDB, with permissions per user |

- **Managed login** (since November 2024, the successor to the classic *hosted UI*, which remains) provides sign-in pages you don't have to build.
- User pools come in feature plans: Lite, Essentials (the default for new pools) and Plus, which adds threat protection (adaptive authentication, compromised-credential checks).
- An ALB can authenticate users with a user pool before requests reach the targets (previous unit).

**Trap:** "the mobile app must upload files directly to S3, and each user may only access their own folder" needs an **identity pool** (credentials for an IAM role whose policy uses the user's identity in the S3 prefix). A user pool alone gives tokens, not AWS credentials. Embedding an IAM user's access keys in the app is always wrong.

**Trap:** Cognito is for your application's end users (customers). Employees signing in to AWS accounts use **IAM Identity Center** (unit 1).

## Together

A serverless order flow: users sign in with a **Cognito user pool**; **API Gateway** checks their token and starts a **Step Functions** execution; the workflow charges the card (Lambda), reserves stock (a direct DynamoDB call), waits for a warehouse callback with a task token, and publishes the result to an EventBridge bus (unit 9).
