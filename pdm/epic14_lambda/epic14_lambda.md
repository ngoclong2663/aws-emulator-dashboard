# Epic 14: Lambda

| | |
|---|---|
| **Status** | Planned (2026-12-02), waiting for approval. Nothing is built |
| **Goal** | A developer can see the functions Terraform made, with what triggers them and whether it may, deploy a Node.js or Python function from a zip, call it and read its log |
| **Depends on** | Epic 13 (EventBridge: rules that target functions), Epic 5 (SQS), Epic 1 (S3, for zips over 12 MB), Epic 3 (IAM roles) |
| **Background** | [docs/aws-emulator/lambda.md](../../docs/aws-emulator/lambda.md) |

## Recommendation
**Build M1, then M2. Skip M3.**

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: See** | **Yes**, for every function, Go included | Creating functions and their triggers is faithful. The most common silent failure, a rule or a bucket that may not call the function, is visible here |
| **M2: Deploy a zip, call it** | **Yes**, for Node.js and Python functions that call AWS services | It runs the real code. For Go, or code that calls the internet or a backend, it can't: the page says so and points to [testing outside the emulator](../../docs/aws-emulator/lambda.md#8-testing-your-own-functions) |
| **M3: Triggers** | **No** | Creating event source mappings, URLs and permissions belongs in Terraform |

## Important limitation
Every Lambda page says so:

> AWS Emulator runs only Node.js and Python functions, and they can reach only the emulator's AWS services: not the internet, a database or your machine. Test other functions outside it.

A function whose runtime the emulator can't run (Go, Java, .NET, Ruby) shows "Can't run in this emulator" next to its name.

## Emulator facts this epic relies on (measured on 1.0.635)
| Fact | Design impact |
|---|---|
| Node.js 20 and 22, Python 3.12 and 3.13 run. Other runtimes are created, then refused at the first call | M2 creates only those four. Others are shown, marked |
| A zip in the call is at most about 12 MB (13 MB: 413). From S3, up to the bucket's 64 MiB | M2: a zip up to 12 MB is uploaded; a bigger one is chosen from S3 |
| A role that doesn't exist is accepted | Both APIs check that it exists and trusts `lambda.amazonaws.com` |
| A wrong handler is found only at the first call (`Runtime.ImportModuleError`) | Both APIs check that the zip holds the handler's file before deploying |
| `UpdateFunctionCode` takes about 4 s, and is refused while the function is `Pending` | Poll the state every second; the button waits for it |
| Logs are in `/aws/lambda/<name>`, with `START`, `END` and `REPORT` | M1 shows the last calls' log |
| Without `add-permission`, EventBridge and S3 don't call the function, and nobody is told | M1: each trigger says whether the function's policy lets it call |
| Environment variables may hold secrets | Their names are shown; a value only when asked for, as for EventBridge inputs |
| About 30 functions take the emulator to 1 GB | The create page shows the emulator's memory use |

## Scope
**In scope**
- **M1:** Functions (runtime, handler, memory, timeout, size, state, last change); a function's page: configuration, environment variable names, triggers (event source mappings, EventBridge rules that target it, URLs) with whether its resource policy allows each, role, recent log. Links from EventBridge rule targets and SQS queues. Tile, navigation, search, home count.
- **M2:** Create a function from a zip (name, Node.js or Python runtime, handler, role, memory, timeout, environment variables), upload a new zip, call it with a JSON event (the result and the last 4 KB of its log), delete.

**Out of scope**
- Writing code in the browser, layers, versions and aliases, container images, provisioned concurrency, Go or other runtimes.
- Creating triggers, URLs or permissions (M3, not recommended): use Terraform.

## User stories
- **LAM-1:** List functions, and see which can run in the emulator.
- **LAM-2:** Open one: configuration, triggers and whether each may call it, role, environment variable names, recent log.
- **LAM-3:** From an EventBridge rule or an SQS queue, follow a Lambda target to its function.
- **LAM-4:** Create a Node.js or Python function from a zip.
- **LAM-5:** Upload a new zip for a function.
- **LAM-6:** Call a function with a JSON event and see what it returned and logged.
- **LAM-7:** Delete a function.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/lambda/functions` | `ListFunctions` |
| GET | `/lambda/functions/detail?name=` | `GetFunctionConfiguration`, `ListEventSourceMappings`, `GetPolicy`, `ListFunctionUrlConfigs`, EventBridge `ListRuleNamesByTarget` |
| GET | `/lambda/functions/env?name=` | `GetFunctionConfiguration`. Never cached: values may be secrets |
| GET | `/lambda/functions/log?name=` | CloudWatch Logs `DescribeLogStreams`, `GetLogEvents` |
| POST | `/lambda/functions` (multipart: zip and settings, or `s3Bucket` and `s3Key`) | IAM `GetRole`, `CreateFunction` (M2) |
| PUT | `/lambda/functions/code?name=` (the same zip or S3 choice) | `UpdateFunctionCode` (M2) |
| POST | `/lambda/functions/invoke?name=` (JSON event) | `Invoke` with `LogType: Tail` (M2) |
| DELETE | `/lambda/functions?name=` | `DeleteFunction` (M2) |

New error codes: `FUNCTION_NOT_FOUND` (404), `FUNCTION_ALREADY_EXISTS`, `FUNCTION_NOT_READY` (409), `INVALID_ZIP`, `HANDLER_NOT_IN_ZIP`, `ROLE_NOT_USABLE`, `RUNTIME_NOT_SUPPORTED` (400), `ZIP_TOO_LARGE` (413).

## Build plan
1. Measure the memory to compile `aws-sdk-lambda` and `aws-sdk-cloudwatchlogs`, one at a time, before adding them.
2. M1: both APIs with `parity-*` steps (functions made by the script with a small zip), then the pages (`/lambda/functions`, `/lambda/functions/view?name=`), following [Epic 12](../epic12_console_home/epic12_console_home.md). Link EventBridge targets and SQS queues to them.
3. M2. `make parity` deploys a zip, calls it, uploads a new one and checks that the next call runs it; a zip without its handler, a missing role and a 13 MB zip must each be refused with their code, in both APIs.
4. Prove the checks by breaking them, one at a time, in each API.
5. Add a small Python function to `infra/terraform-example`, with an SQS trigger and an EventBridge rule target.
6. Browser tests, design checks, docs.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: See | LAM-1 to LAM-3 | A function made by Terraform shows with its triggers, and a rule that may not call it says so |
| M2: Deploy and call | LAM-4 to LAM-7 | A zip deployed from the console runs, and a new zip replaces it |
| M3: Triggers (not recommended) | | |
