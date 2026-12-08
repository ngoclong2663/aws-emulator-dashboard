# AWS Step Functions in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-08) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. Step Functions, in one minute
Step Functions runs **workflows**. A workflow is a **state machine**, written in JSON (the Amazon States Language): states, and how one leads to the next.

- **Task** calls a service: a Lambda function (`arn:aws:states:::lambda:invoke`), or another service directly, such as DynamoDB (`arn:aws:states:::dynamodb:putItem`), SQS or SNS.
- **Choice** branches on the data; **Parallel** runs branches at once; **Map** runs the same steps for each item; **Wait** waits; **Pass**, **Succeed** and **Fail** shape the data or end the run.
- A Task can **Retry** an error (with backoff) and **Catch** it to go to another state.
- A Task can **wait for a callback**: with `.waitForTaskToken` it hands `$$.Task.Token` to someone else (in an SQS message, say) and pauses until they call `SendTaskSuccess` or `SendTaskFailure` with it.
- **Standard** workflows run up to a year, exactly once, and keep their history for 90 days. **Express** workflows run up to 5 minutes and keep no history: you see them in CloudWatch Logs, if logging is on. You can start an Express workflow **synchronously** and get its result back.
- The state machine has an **IAM role**: every Task runs with its permissions.

## 2. How the API works
JSON over HTTP (`X-Amz-Target: AWSStepFunctions.<Operation>`), under the service name `states` (CLI: `stepfunctions`; Terraform endpoint: `sfn`). A state machine and an execution are addressed by their **ARN**.

| Group | Operations |
|---|---|
| State machines | `CreateStateMachine`, `ListStateMachines`, `DescribeStateMachine`, `UpdateStateMachine` (definition, role, logging), `DeleteStateMachine`, `ValidateStateMachineDefinition` |
| Executions | `StartExecution`, `StartSyncExecution` (Express), `ListExecutions` (Standard), `DescribeExecution`, `GetExecutionHistory`, `StopExecution`, `RedriveExecution` |
| Callbacks | `SendTaskSuccess`, `SendTaskFailure`, `SendTaskHeartbeat` |
| Versions and aliases | `PublishStateMachineVersion`, `ListStateMachineVersions`, `CreateStateMachineAlias`, `ListStateMachineAliases` |
| Testing | `TestState` (one state, with an input) |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

## 3. What AWS Emulator gives you
- **Workflows really run**, with your Lambda functions and direct DynamoDB, SQS and SNS calls, and **the role's permissions are enforced**.

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_sfn_state_machine` (Standard, and Express with `logging_configuration`) applies with its role and log group in under a second each, and re-plans with **no changes** |
| A Standard workflow | Pass, Choice, Wait (1 s), a Lambda task with `ResultSelector`, Parallel and an inline Map **succeeded** in 1.5 s with the right output (`{"result":{"value":42},"branches":["a","b"],"mapped":[1,2,3],…}`). Its history had 39 events with AWS's types (`TaskScheduled`, `ParallelStateStarted`, `MapIterationStarted`, …) |
| **The role** | Without `lambda:InvokeFunction`, the task fails with `Lambda.AWSLambdaException` "User: arn:aws:sts::000000000000:assumed-role/<role>/… is not authorized to perform: lambda:InvokeFunction on resource: … because no identity-based policy allows the lambda:InvokeFunction action". The same for the other services the role lacks |
| Function errors | A function that raises: `TaskFailed` with error `ValueError` and the function's error JSON as the cause |
| **Retry and Catch** | `Retry` with `MaxAttempts: 2` made **3 attempts**; then `Catch` went to a Fail state, and the execution failed with that state's error and cause |
| Runtime errors | A Choice on a missing field: `States.Runtime` "An error occurred while executing the state 'Check' (entered at the event id #4). Invalid path '$.fail': The choice state's condition path references an invalid value." (as on AWS: use `IsPresent`) |
| **Express** | `StartSyncExecution` returns the status, the output and billing details (64 MB, 100 ms). `ListExecutions` on an Express state machine is refused (`StateMachineTypeNotSupported`), as on AWS. An Express execution's ARN has `:express:` in it |
| Direct integrations | `dynamodb:putItem`, `sqs:sendMessage` and `sns:publish` wrote for real; their output carries AWS's `SdkHttpMetadata` |
| **Task token** | `sqs:sendMessage.waitForTaskToken` sent `$$.Task.Token`; the execution stayed `RUNNING` until `SendTaskSuccess`, then `SUCCEEDED` with the output given. With `TimeoutSeconds: 2` and no callback: `TaskTimedOut`, and the execution `FAILED` with `States.Timeout`; sending the token afterwards: `TaskTimedOut`. `SendTaskFailure` fails the execution with the error and cause given |
| Logging | `UpdateStateMachine` with a log group is refused until the role may write logs ("The state machine IAM Role is not authorized to access the Log Destination"). Then each Express run writes AWS's JSON events (17 for a three-task run) |
| Stop and redrive | `StopExecution` → `ABORTED` with the error given. `RedriveExecution` reruns a failed execution from its failed state (`redriveCount` 1) |
| Versions and aliases | `PublishStateMachineVersion`, `CreateStateMachineAlias` and starting an execution through `<arn>:live` work |
| `TestState` | Ran a Pass state with an input and returned its output |
| Validation | `ValidateStateMachineDefinition` returned `FAIL` with "Missing 'Next' target: Nope" |
| Tags | Work, and **the tagging API finds state machines** ([tagging.md](tagging.md)) |

### Known gaps
- Not measured: Distributed Map, `.sync` integrations (ECS, Batch, Glue), activities, JSONata, EventBridge or API Gateway starting an execution, a Wait of hours, the 25,000-event history limit.
- A Lambda function that was called keeps memory in the emulator after it is deleted: see [lambda.md](lambda.md), and test on a separate emulator.
- Everything is in memory: state machines and executions disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
SM=$(aws stepfunctions create-state-machine --name hello --role-arn arn:aws:iam::000000000000:role/hello-sfn \
  --definition '{"StartAt":"Hi","States":{"Hi":{"Type":"Pass","Result":{"hello":"world"},"End":true}}}' \
  --query stateMachineArn --output text)
EX=$(aws stepfunctions start-execution --state-machine-arn $SM --input '{}' --query executionArn --output text)
aws stepfunctions describe-execution --execution-arn $EX --query '{status:status,output:output}'
aws stepfunctions get-execution-history --execution-arn $EX --query 'events[].type'
```
The role must trust `states.amazonaws.com` and allow what the tasks call (`lambda:InvokeFunction`, `sqs:SendMessage`, …).

### Terraform (what we applied, trimmed)
```hcl
resource "aws_sfn_state_machine" "std" {
  name       = "tf24-std"
  role_arn   = aws_iam_role.sfn.arn
  definition = jsonencode({ StartAt = "Hello", States = { Hello = { Type = "Pass", Result = { hello = "world" }, End = true } } })
}

resource "aws_sfn_state_machine" "exp" {
  name       = "tf24-exp"
  type       = "EXPRESS"
  role_arn   = aws_iam_role.sfn.arn
  definition = jsonencode({ StartAt = "Hello", States = { Hello = { Type = "Pass", End = true } } })
  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.sfn.arn}:*"
    include_execution_data = true
    level                  = "ALL"
  }
  depends_on = [aws_iam_role_policy.sfn_logs] # the role must be able to write logs first
}
```
Add `sfn = "https://127.0.0.1:9297"` (and `iam`, `logs`) to the provider's `endpoints`.

## 5. In the console
- **Step Functions** (epic 24): `/stepfunctions` lists state machines with their type, status, role and creation date; create one (name, Standard or Express, the definition, a role from IAM, logging to a log group with its level and "include execution data"). A definition the emulator refuses shows its diagnostics (`ValidateStateMachineDefinition`) above the editor.
  - **A state machine's page** (`/stepfunctions/machine?arn=`):
    - **Start an execution** with a name and input. A Standard run opens its page; an Express run is started synchronously and its status, output or error, and its log lines when logging is on, are shown in place.
    - **Executions** (Standard): the 50 newest, with status, start and duration.
    - **States**: in the order a run meets them (Parallel branches and Map steps indented), with their type and what they call.
    - **What the role may do**: for each Task, whether the role allows the action it needs (`lambda:InvokeFunction` on the function, `sqs:SendMessage` on the queue, `dynamodb:PutItem` on the table, …), and the logging permission when logging is on.
    - **Test a state** (`TestState`): pick a state, edit its JSON and an input, and see its output or error.
    - The definition, versions and aliases (read-only), details, tags; Edit (the same form as create) and Delete.
  - **An execution's page** (`/stepfunctions/execution?arn=`; it refreshes every 2 seconds while running):
    - **Why it ended this way**: a verdict from the history, such as the role missing an action (with the action and resource), a function's error, the retries made before a Catch, a Choice on a missing field, or a callback that timed out or was answered with `SendTaskFailure`.
    - **<state> waits for a callback**: while a `.waitForTaskToken` task waits, its token, and buttons for `SendTaskSuccess` (with an output) and `SendTaskFailure` (with an error and a cause).
    - **States it went through**: each state with its type, result, error and duration; "Show" opens its input and output.
    - Input and output, Stop (with an error and cause), Redrive for a failed run, and details.
  - Home counts state machines; *Resources by tag* links to a state machine's page.
  - **Course:** unit 10's Step Functions lesson has a Try it: a workflow that calls `course-hello` and then waits for a callback through an SQS queue. The first run fails because the role can't call the function; add the permission, Redrive, send the callback; a second run answered with `SendTaskFailure` fails with that error.

## 6. Practical rules
1. Use the emulator to check a workflow's logic, its retries and catches, its callbacks and its role's permissions: they behave as on AWS.
2. Give the role every action its tasks call. A missing one fails the task with AccessDenied, here as on AWS.
3. Guard a Choice on an optional field with `IsPresent`.
4. Turn on logging for Express workflows, or you won't see their runs; the role must be allowed to write logs.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Step Functions developer guide](https://docs.aws.amazon.com/step-functions/latest/dg/welcome.html), [Amazon States Language](https://states-language.net/spec.html), [wait for a callback with a task token](https://docs.aws.amazon.com/step-functions/latest/dg/connect-to-resource.html#connect-wait-token)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-08
