**AWS Lambda** runs your code without servers to manage. You upload a function, and Lambda runs it when something calls it: an API request, a message, a file landing in S3, a schedule. You pay per request and for the time it runs (GB-seconds), and nothing when it's idle.

## How a function is called

| Invocation | Who calls | What happens on error |
|---|---|---|
| **Synchronous** | API Gateway, an ALB, a function URL, the SDK: the caller waits for the result | The caller gets the error and decides whether to retry |
| **Asynchronous** | S3, SNS, EventBridge: Lambda queues the event and answers at once | Lambda retries twice, then sends the event to a **destination** or a dead-letter queue (unit 9) |
| **Event source mapping** | Lambda polls SQS, Kinesis, DynamoDB Streams, MSK and calls the function with batches | Depends on the source: the message returns to the queue, or the shard waits |

## Limits worth knowing

| Setting | Value |
|---|---|
| Memory | 128 MB to 10,240 MB. CPU grows with memory (a full vCPU at 1,769 MB) |
| Timeout | Up to **30 minutes**. Older material and many practice questions say 15 minutes |
| `/tmp` storage | 512 MB to 10,240 MB |
| Payload | 6 MB synchronous; **1 MB** asynchronous since October 2025 (older material: 256 KB) |
| Package | 50 MB zipped by direct upload (larger from S3), 250 MB unzipped with layers; **container images** up to 10 GB |
| Environment variables | 4 KB in all |
| Concurrency | 1,000 per Region by default, a soft limit you can raise |

There's no memory setting for CPU alone: a CPU-bound function gets faster when you give it more memory, and can cost less overall because it runs for less time.

**Trap:** a job that needs hours, a GPU, or more than 10 GB of memory doesn't fit Lambda. Use Batch, ECS on Fargate or EC2 instead.

## Concurrency

**Concurrency** is the number of calls running at the same time. Each needs its own **execution environment**. A new environment means a **cold start**: Lambda loads your code and runs its initialization before the handler. Later calls reuse warm environments.

- Each function can add **1,000 environments every 10 seconds**, up to the account's limit. Calls beyond the limit are **throttled**: synchronous callers get a `429` error, asynchronous events are retried for up to 6 hours.
- **Reserved concurrency** sets aside part of the account's concurrency for one function, and is also its maximum. Use it to protect a critical function from others using up the pool, or to stop a function overwhelming a database behind it. It costs nothing. Set to 0, it stops the function entirely.
- **Provisioned concurrency** keeps a number of environments initialized and ready, so those calls have no cold start. It's billed while configured. Use it for latency-sensitive APIs; schedule it with Application Auto Scaling for known peaks.
- **SnapStart** (Java, Python and .NET) snapshots an initialized environment and resumes from it, cutting cold starts without keeping environments running. It's free for Java; Python and .NET pay a small charge to cache and restore the snapshot.

**Trap:** "the function overloads the database during spikes" is solved by reserved concurrency as a cap (or a queue in front, unit 9, or RDS Proxy, unit 6), not by more memory.

```tryit
{
  "title": "A function, a call, and a throttle",
  "href": "/lambda/functions",
  "steps": [
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a role that Lambda may use, with the permission to write logs:",
      "code": "aws iam create-role --role-name course-hello-role --assume-role-policy-document \\\n  '{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"lambda.amazonaws.com\"},\"Action\":\"sts:AssumeRole\"}]}'\naws iam attach-role-policy --role-name course-hello-role \\\n  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
    },
    {
      "text": "Write a three-line Python function, zip it, and create the function:",
      "code": "printf 'def handler(event, context):\\n    print(\"event:\", event)\\n    return {\"hello\": event.get(\"name\", \"world\")}\\n' > app.py\nzip course-hello.zip app.py\naws lambda create-function --function-name course-hello --runtime python3.12 \\\n  --handler app.handler --timeout 10 --zip-file fileb://course-hello.zip \\\n  --role arn:aws:iam::000000000000:role/course-hello-role"
    },
    "Open **Functions** and then `course-hello`. Under **Test**, replace the event with `{\"name\": \"course\"}` and press **Test**: it shows **It returned** `{\"hello\": \"course\"}`, and the **Log of this call** with the line the function printed and its `REPORT` line (duration, memory).",
    {
      "text": "Set the function's reserved concurrency to 0, which stops every call:",
      "code": "aws lambda put-function-concurrency --function-name course-hello --reserved-concurrent-executions 0"
    },
    "Press **Test** again: the call is refused with a throttling error, and the function never runs.",
    {
      "text": "Remove the limit, and the next **Test** works again:",
      "code": "aws lambda delete-function-concurrency --function-name course-hello"
    }
  ],
  "note": "The code really runs in the emulator, and reserved concurrency 0 really throttles it. The emulator keeps about 18 MB of memory for each function that was called, even after it's deleted; restart it (make emulator-restart) after a lot of Lambda exercises."
}
```

## Cost in one line

Requests plus GB-seconds: memory times duration. A Compute Savings Plan (unit 3) also discounts Lambda. Functions on **Arm** (Graviton) cost less per GB-second than on x86.
