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

```tryit
{
  "title": "A workflow whose role is missing a permission, then waits for a callback",
  "href": "/stepfunctions",
  "steps": [
    {
      "text": "Start from the function `course-hello` of the Lambda lesson's Try it (its first two steps are enough). Make a queue for approvals, and a role that Step Functions may assume and that may send to queues, but not call functions:",
      "code": "aws sqs create-queue --queue-name course-approvals > /dev/null\naws iam create-role --role-name course-flow-role --assume-role-policy-document \\\n  '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"states.amazonaws.com\"},\"Action\":\"sts:AssumeRole\"}]}' > /dev/null\naws iam put-role-policy --role-name course-flow-role --policy-name queue \\\n  --policy-document '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"sqs:SendMessage\",\"Resource\":\"*\"}]}'"
    },
    {
      "text": "Open **Step Functions** and choose **Create state machine**. Name it `course-flow`, keep **Standard**, replace the definition with this one, pick the role `course-flow-role`, and create it:",
      "code": "{\n  \"StartAt\": \"Greet\",\n  \"States\": {\n    \"Greet\": {\n      \"Type\": \"Task\",\n      \"Resource\": \"arn:aws:states:::lambda:invoke\",\n      \"Parameters\": {\n        \"FunctionName\": \"course-hello\",\n        \"Payload.$\": \"$\"\n      },\n      \"ResultSelector\": {\n        \"greeting.$\": \"$.Payload\"\n      },\n      \"ResultPath\": \"$.greet\",\n      \"Next\": \"Approve\"\n    },\n    \"Approve\": {\n      \"Type\": \"Task\",\n      \"Resource\": \"arn:aws:states:::sqs:sendMessage.waitForTaskToken\",\n      \"Parameters\": {\n        \"QueueUrl\": \"https://sqs.us-east-1.amazonaws.com/000000000000/course-approvals\",\n        \"MessageBody\": {\n          \"token.$\": \"$$.Task.Token\",\n          \"greeting.$\": \"$.greet.greeting\"\n        }\n      },\n      \"ResultPath\": \"$.approval\",\n      \"Next\": \"Done\"\n    },\n    \"Done\": {\n      \"Type\": \"Succeed\"\n    }\n  }\n}"
    },
    "Its page opens. **States** lists `Greet` (calls the function) and `Approve` (waits for a callback). **What the role may do** says the role may `sqs:SendMessage` but **not** `lambda:InvokeFunction`, which `Greet` needs.",
    "Under **Start an execution**, enter `{\"name\": \"course\"}` as the input and press **Start execution**. The execution's page opens and fails within a second: **Why it ended this way** says the role may not `lambda:InvokeFunction` on `course-hello`. The emulator checks the role as AWS does.",
    {
      "text": "Give the role the permission it lacks:",
      "code": "aws iam put-role-policy --role-name course-flow-role --policy-name invoke \\\n  --policy-document '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"lambda:InvokeFunction\",\"Resource\":\"*\"}]}'"
    },
    "On the failed execution, press **Redrive**, then **Refresh**: the run starts again from the state that failed. `Greet` succeeds this time, and the page shows **Approve waits for a callback**, with the task token it sent to the queue. Nothing runs, or costs, while it waits.",
    "Keep **Success**, change the output if you like, and press **Send success**. Refresh: the execution **Succeeded**, after one redrive. **States it went through** lists both states, and **Show** on `Approve` gives the output you sent.",
    "Start another execution, and this time choose **Failure** in the callback panel, with the error `Rejected`, and send it. The execution fails: `Approve` has no **Catch**, so the error ends the run. A worker would call `SendTaskSuccess` or `SendTaskFailure` with the token it found in the message.",
    {
      "text": "Delete the state machine with **Delete** at the top of its page, then the role and the queue:",
      "code": "aws iam delete-role-policy --role-name course-flow-role --policy-name queue\naws iam delete-role-policy --role-name course-flow-role --policy-name invoke\naws iam delete-role --role-name course-flow-role\naws sqs delete-queue --queue-url $(aws sqs get-queue-url --queue-name course-approvals --query QueueUrl --output text)"
    }
  ],
  "note": "On AWS, a Standard execution can wait for a callback for up to a year; set TimeoutSeconds (or HeartbeatSeconds) on the Task so an answer that never comes ends the run. Express workflows can't wait for a callback. The emulator runs the functions, queues and tables a workflow calls, so what you see here is what would run on AWS."
}
```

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

```tryit
{
  "title": "Sign a user in, then trade the token for AWS credentials",
  "href": "/cognito",
  "steps": [
    "Open **Cognito** and choose **Create user pool**. Name it `course-users`, keep **Email address** for signing in and the password policy (8 characters, with a lowercase letter, an uppercase letter and a number), and create it.",
    "On its page, under **App clients**, choose **Create app client**: name it `course-web`, keep the password and refresh token flows, and create it.",
    "Under **Users**, choose **Create user**: `ana@example.com`, a **Temporary** password `Temppass1`. Her status is **Must change password**. The emulator sends nothing, and Cognito on AWS would email her the password.",
    "Under **Sign in as a user**, sign in as `ana@example.com` with `Temppass1`: Cognito asks for a new password (`NEW_PASSWORD_REQUIRED`). Enter `short` as the new password and sign in: refused, and the check quotes the pool's policy. Enter `Coursepass1` instead: **Signed in**.",
    "Read the result: the ID token says who she is (`email`, `sub`), the access token what she may do (`scope`, `client_id`), and the **Signature** check verified the ID token against the pool's public keys, as an API would.",
    "In the **Users** table, choose **Disable** for her and sign in again: refused, because the user is disabled. Choose **Enable**.",
    "Open **Identity pools** and choose **Create identity pool**: name it `course ids`, choose **Add user pool** and pick `course-users` with `course-web`, leave the role empty, and create it. Its page shows **The trust policy a role needs**: copy it with the copy icon and save it as `trust.json`.",
    {
      "text": "Make the role that signed-in users will get:",
      "code": "aws iam create-role --role-name course-ids-auth --assume-role-policy-document file://trust.json > /dev/null\naws iam put-role-policy --role-name course-ids-auth --policy-name read-buckets \\\n  --policy-document '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"s3:ListAllMyBuckets\",\"Resource\":\"*\"}]}'"
    },
    "Choose **Edit** on the identity pool, pick `course-ids-auth` as the **Authenticated role**, and save. **Authenticated role** now passes its trust checks: the policy names this identity pool.",
    "Under **Get AWS credentials as a user**, sign in as `ana@example.com` with `Coursepass1`, then press **Get AWS credentials**: **Granted**. STS says the credentials belong to `assumed-role/course-ids-auth/CognitoIdentityCredentials`: what she may do is now the role's policy. The secret key stays on the console's server.",
    "Edit the identity pool again, **Remove** the user pool, save, and get credentials again: refused, because `GetId` finds no identity provider in the pool. An identity pool gives credentials only for the sign-ins it trusts.",
    {
      "text": "Delete the identity pool and the user pool with **Delete** at the top of their pages, then the role:",
      "code": "aws iam delete-role-policy --role-name course-ids-auth --policy-name read-buckets\naws iam delete-role --role-name course-ids-auth"
    }
  ],
  "note": "The emulator delivers no confirmation codes and serves no hosted sign-in page (managed login): confirm users from the console or with AdminConfirmSignUp. It also doesn't replace ${cognito-identity.amazonaws.com:sub} in policies, so the \"each user's own S3 folder\" policy denies everything there, while on AWS it works."
}
```

## Together

A serverless order flow: users sign in with a **Cognito user pool**; **API Gateway** checks their token and starts a **Step Functions** execution; the workflow charges the card (Lambda), reserves stock (a direct DynamoDB call), waits for a warehouse callback with a task token, and publishes the result to an EventBridge bus (unit 9).
