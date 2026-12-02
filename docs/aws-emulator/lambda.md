# Lambda in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-01) in Docker on macOS, in separate emulators, with the AWS CLI v2 and Terraform (provider 5.x). 123 language checks also ran on real Node 22 and Python 3.12, to know what is right. **1.0.961**, the newest LTS that day: see §6. Everything here is **measured** by our own probes, unless it says otherwise.

## 1. In short
**Your code really runs, in Node.js and Python, and triggers work. But the interpreters are the emulator's own, and functions can't reach databases or the internet.**

| Your function | Use the emulator? |
|---|---|
| Calls AWS services (S3, DynamoDB, SQS, SNS, SSM, Secrets Manager) in Node.js or Python | **Yes** |
| Is started by SQS, DynamoDB streams, S3, SNS, EventBridge, an HTTP API or a URL | **Yes** |
| Connects to PostgreSQL, MySQL or Redis | **No** |
| Calls an API on the internet, or a container on your machine | **No** |
| Uses packages with native code (numpy, pydantic, cryptography, Prisma's engine) | **No** |
| Is written in Java, .NET, Ruby, Go or Rust | **No**: `InvalidRuntimeException` at the first call. Go's `provided.al2023` too, on 1.0.635 and 1.0.961. Test it outside the emulator: [§8](#8-testing-your-own-functions) |

- **Fidelity (1.0.635):** 2,688 of 3,112 checks pass (**86%**).
- No Docker and no setting are needed: the image holds neither Node nor Python.

## 2. Running code
| | |
|---|---|
| Runtimes | `nodejs20.x`, `nodejs22.x`, `python3.12` and `python3.13` ran. Others can be created but not called |
| Environment variables, handler, context, request ID | Work |
| Errors and stack traces, `FunctionError` | As on AWS |
| Timeout | Enforced (`Sandbox.Timedout`) |
| AWS SDK | Included, for both. It finds the emulator by itself: no endpoint to set |
| Logs | In `/aws/lambda/<name>`, with `START`, `END` and `REPORT`, **only when the role may write logs** (`logs:CreateLogGroup`, `CreateLogStream`, `PutLogEvents`, as `AWSLambdaBasicExecutionRole` gives). Without, nothing is written and nobody is told, as on AWS |
| A function that throws | `FunctionError: Unhandled`, and the error and its stack in the payload |
| Environment variables | Reserved names (`AWS_REGION`…) are refused. **A name AWS refuses, such as `1bad`, is accepted** |
| `ListFunctions` | 50 per page, then a marker |
| Layers, versions, aliases, dry run, reserved concurrency 0 | Work |
| Payload over 6 MB | Refused (413) |
| **State between calls** | **None on 1.0.635**: global variables and `/tmp` start again each time, so caching a connection or a secret isn't tested |
| Container images | Not tested: needs an image in the emulator's ECR |

## 3. The interpreters
| | Same answer as the real one | Missing or wrong |
|---|---|---|
| Node.js | 51 of 69 checks | `node:module`, `http2`, `tty`, `util/types`, `console`; RSA, EC and scrypt; `Intl` time zones; `AbortSignal.timeout`; web streams; `AsyncLocalStorage`; WebAssembly; child processes |
| Python | 47 of 54 checks | Threads, sockets, XML (`expat`), `bz2`, multiprocessing, listing `/tmp` |

**Wrong without an error (Node.js):** `new URL("../b", base)` keeps the `..`, `AsyncLocalStorage` gives `null` after an `await`, and error texts differ ("cannot read property 'x' of null").

| Packages | Work | Don't |
|---|---|---|
| Node.js (bundled with esbuild, CommonJS) | zod, lodash, dayjs, uuid, bcryptjs, middy, Hono, the AWS SDK and `lib-dynamodb` | Express, axios, jsonwebtoken, Powertools, `pg`, `ioredis` |
| Python | boto3, Powertools, PyJWT, PyYAML, Jinja2, dateutil | requests, pydantic, FastAPI, Flask, SQLAlchemy, numpy, cryptography, `pg8000`, `redis` |

- **Bundle Node.js functions** as CommonJS. A package of 9,800 files failed with "Cannot find module 'index'"; 5,000 files worked. An ESM bundle that uses `createRequire` fails, because `node:module` is missing.

## 4. Network
A function reaches the emulator's own AWS services, and function URLs. Nothing else:
- The internet: "addresses no service this emulator serves".
- Node.js: every TCP connection fails (`ENOSYS`), also to the emulator's own RDS and ElastiCache.
- Python: a raw socket does connect to the emulator's RDS and ElastiCache, but the drivers we tried don't load.

## 5. Triggers (all delivered, about 1 s)
| | |
|---|---|
| SQS | Also removes the message, and a message that fails goes to the dead-letter queue after `maxReceiveCount` |
| DynamoDB streams, S3 notifications, SNS | Work. Permissions are checked: without `add-permission`, EventBridge doesn't call the function |
| Who may call (measured with EventBridge) | The function's policy is enforced with its `SourceArn` condition: a permission for another rule doesn't let this one call. `lambda:*` without a condition lets every rule. A refused call is counted as a failed delivery of the rule |
| An SQS trigger | Refused at creation when the role may not read the queue, as on AWS |
| Deleting a function | Its SQS trigger and the rules that target it stay |
| Asynchronous calls | Failures go to the destination and to the dead-letter queue |
| Function URL, HTTP API | Real addresses, `https://127.0.0.1:<random port>/…`. **The port is inside the container**: your machine can't reach it |
| EventBridge, Scheduler, Pipes, Step Functions | See [eventbridge.md](eventbridge.md) |

### Memory
**Measured on 2026-12-02 (1.0.635): the emulator keeps memory it never gives back.**

| What you do | Memory it keeps |
|---|---|
| Call the same function again | Nothing more after the first call (about 12 MB) |
| Upload new code and call it | About 5 to 9 MB per upload |
| Create, call and delete a function | **About 18 MB, after the delete too** |
| Create and delete a function never called | About 0.5 MB |

At 2 GB the emulator is killed, and everything in it is lost: about 80 functions created, called and deleted are enough. A test that deploys new functions in a loop fills it; restart the emulator from time to time (`make emulator-restart`, then `make tf-apply`). `make parity` keeps about 150 MB per run, so it skips Lambda when the emulator is above 1.3 GB.

Each function's code stays in the emulator's memory. One 34 MB package took it to 575 MB, and about 30 functions to 958 MB. **An emulator limited to 600 MB was killed by it, which loses everything.** The normal limit is 2 GB: watch it with large packages.

### Terraform
Function, alias, URL, event source mapping, permission and log group apply, show no drift, and destroy. A function takes 5 s, an SQS queue 25 s.

## 6. 1.0.961
- Variables and `/tmp` are kept between calls, as on AWS.
- Node.js 53 of 69, Python 49 of 54 (threads work). Express, `pg`, `ioredis` and axios still fail.
- A function URL without authentication also needs the `lambda:InvokeFunction` permission, or answers 403.

## 7. Deploying a zip (measured 2026-12-02, 1.0.635)
| | |
|---|---|
| Zip in the call (`--zip-file`) | 11 MB works, 13 MB gets HTTP 413: the zip travels base64-encoded, inside the emulator's 16 MiB request limit. **About 12 MB at most** |
| Zip from S3 (`--code S3Bucket=…,S3Key=…`) | 13, 40 and 60 MB work and run. The limit is the bucket's: **64 MiB per bucket**, see [s3.md](s3.md) |
| `update-function-code` | `InProgress`, then `Successful` after about 4 s. The next call runs the new code |
| Updating right after creating | Refused while the function is `Pending` (`ResourceConflictException`), as on AWS |
| A role that doesn't exist | **Accepted**. AWS refuses it |
| A Go (`provided.al2023`) zip | Accepted, then refused at the first call |
| Memory | About 115 MB of packages took the emulator from 450 to 620 MB |

## 9. In the console
- **Functions** (`/lambda/functions`): runtime (marked when the emulator can't run it), handler, memory, timeout, size.
- **A function's page:** details, **Test** (an event in, what it returned and the end of its log out), triggers (SQS and stream mappings, EventBridge rules with whether the function's policy lets each call it, URLs), resource policy, environment variable names (values only when asked for, forgotten when the page is left), and the latest log.
- A rule that may not call it shows the `aws lambda add-permission` command that fixes it. The rule's own page says the same about its Lambda targets.
- **Create function** from a zip of up to 12 MB, or one in S3; **Upload new zip** replaces the code. Before deploying, both APIs check what the emulator would accept and AWS refuse (a role that doesn't exist, an environment name), and what would fail only at the first call (a zip without the handler's file).
- **Delete** says which triggers still point to the function.
- A queue's page lists the functions it triggers.

## 8. Testing your own functions
The emulator can't run Go, and its functions can't reach the internet or your machine. So run your function **outside** the emulator, and let its AWS calls go **to** the emulator. Both ways below were measured on 2026-12-02 with a Go and a Python handler that fetch `https://example.com`, call a backend on this machine and write to DynamoDB in the emulator: **all three worked, in both languages, both ways**, with TLS verified.

### As a normal process (simplest)
Call the handler from a small `main` (Go) or `__main__` (Python) with the event as JSON, and point the AWS SDK at the emulator with its config files:

```bash
export AWS_CONFIG_FILE=~/.aws/emulator/9297/config                         # endpoint and CA certificate
export AWS_SHARED_CREDENTIALS_FILE=~/.aws/emulator/9297/emulator_credentials
go run . < event.json            # or: python app.py < event.json
```

The Go SDK v2 and boto3 both read `endpoint_url` and `ca_bundle` from that config. The console's **Send event** page shows which rules match an event, so it can be copied from there.

### With AWS SAM, in the real Lambda runtimes
`sam local invoke` runs the function in AWS's Lambda images (Go on `provided.al2023`, Python, Node.js), with the internet. Three things are needed:

```bash
export DOCKER_HOST=unix://$HOME/.docker/run/docker.sock                    # Docker Desktop's socket: SAM doesn't find it alone
export AWS_SHARED_CREDENTIALS_FILE=~/.aws/emulator/9297/emulator_credentials
IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' aws-emulator-9297)
sam local invoke MyFn -e event.json --env-vars env.json --add-host localhost:$IP
```

- `env.json` sets `AWS_ENDPOINT_URL=https://localhost:9297`, and the template sets `AWS_CA_BUNDLE` to a copy of `ca.pem` inside the code folder (`/var/task/ca.pem`). Copy it again after each emulator start: it changes. Don't commit it.
- **Why `localhost`:** the emulator's certificate is valid only for `localhost` and `127.0.0.1`. The function's container can't reach the emulator at either, and `--docker-network host` is ignored. `--add-host` adds the emulator's address to `localhost`: nothing listens on 9297 inside the container, so the connection falls through to the emulator, and the name matches the certificate.
- A backend on your machine is at `http://host.docker.internal:<port>`.
- SAM pulls about 1 GB of images per runtime the first time.

### What neither way tests
The emulator can't call a function that runs outside it. An EventBridge rule, an SQS trigger or a schedule doesn't start your local function: call it with the event yourself. That the rule matches and may call the function is what the emulator checks (see [eventbridge.md](eventbridge.md)).

## Sources
- Our probes, 2026-12-01
- [What is AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html): nothing about Lambda
- [An issue of October 2026](https://github.com/aws/aws-emulator/blob/main/issues/things-that-do-not-work/20261022T213144Z-lambda-invoke-refuses-every-real-invocation-with-notimplemented.md) says that calling a function isn't implemented. **It no longer holds** on either version we tested
- [AWS Emulator releases](https://github.com/aws/aws-emulator/releases) (fidelity scores)
