# Amazon API Gateway HTTP APIs in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2, curl and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What an HTTP API is, in one minute
API Gateway puts an HTTPS endpoint in front of your code. It has three kinds of API: **REST APIs** (the first, with the most features), **HTTP APIs** (simpler, cheaper, faster) and **WebSocket APIs**. These notes cover HTTP APIs, the API Gateway **v2** API.

- A **route** matches a method and a path: its **route key**, such as `GET /hello` or `ANY /orders/{proxy+}`. `$default` matches whatever no other route does.
- A route sends the request to an **integration**. A Lambda proxy integration (`AWS_PROXY`) calls a function with the whole request (payload format 2.0) and returns what the function answers.
- A **stage** publishes the API. The `$default` stage serves the API at the root of its URL; with **auto deploy**, every change goes live at once.
- A stage can **throttle**: past a rate (requests a second) and a burst, callers get 429.
- The function must allow `apigateway.amazonaws.com` to call it (a Lambda permission).

On AWS the endpoint is `https://<api-id>.execute-api.<region>.amazonaws.com`.

## 2. How the API works
REST with JSON bodies, under the service name `apigateway` (CLI: `apigatewayv2`; Terraform endpoint: `apigatewayv2`). An API is addressed by its **ID**.

| Group | Operations |
|---|---|
| APIs | `CreateApi`, `GetApis`, `GetApi`, `UpdateApi`, `DeleteApi` |
| Integrations | `CreateIntegration`, `GetIntegrations`, `GetIntegration` |
| Routes | `CreateRoute`, `GetRoutes`, `GetRoute` |
| Stages and deployments | `CreateStage` (`AutoDeploy`, `DefaultRouteSettings` for throttling), `GetStage`, `CreateDeployment` |
| Tags | `TagResource`, `UntagResource`, `GetTags` |
| Permission (Lambda) | `AddPermission` for `apigateway.amazonaws.com` |

## 3. What AWS Emulator gives you
- **The API really answers HTTPS and runs your function.**

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_apigatewayv2_api` (`protocol_type = "HTTP"`), `aws_apigatewayv2_integration` (`AWS_PROXY`, payload format 2.0, a Node.js 22 function), `aws_apigatewayv2_route` (`GET /hello`), `aws_apigatewayv2_stage` (`$default`, auto deploy) and `aws_lambda_permission` apply, re-plan with **no changes**, and destroy. Each took under a second (the function 5 s) |
| Endpoint | **`https://127.0.0.1:<port>/_aws/execute-api/<api-id>`**, on a port of its own (45839 in the probe), not the emulator's main port. `get-apis` and Terraform's `api_endpoint` return it |
| **A route** | `GET /hello` → **200** with the function's answer (`{"path":"/hello"}`): the real Lambda function ran, and its event carried the path |
| Unknown route | `GET /nope` → **404** `{"message":"Not Found"}`, as on AWS |
| TLS | Verifies with the emulator's CA certificate (`curl --cacert ~/.aws/emulator/<port>/ca.pem`) |
| Tagging API | Doesn't find HTTP APIs ([tagging.md](tagging.md)) |

### Known gaps
- The endpoint's port is a random one. Our probes called it from a container on the emulator's network. Calling it from the Mac wasn't measured: see [elbv2.md](elbv2.md) §4 for load balancers, which work the same way.
- Not measured: throttling (429), a call without the Lambda permission, payload format 1.0 and the full event, authorizers (JWT, Lambda, IAM), CORS, other integration types, custom domains, other stages, access logs, REST APIs and WebSocket APIs.
- A Lambda function that was called keeps memory in the emulator after it is deleted: see [lambda.md](lambda.md), and test on a separate emulator.
- Everything is in memory: APIs disappear when the emulator stops.

## 4. Using it

### AWS CLI and curl (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
API=$(aws apigatewayv2 get-apis --query 'Items[0].ApiEndpoint' --output text)
echo $API                                                   # https://127.0.0.1:<port>/_aws/execute-api/<api-id>
curl -sS --cacert ~/.aws/emulator/9297/ca.pem $API/hello     # 200, the function's answer
curl -sS --cacert ~/.aws/emulator/9297/ca.pem $API/nope      # 404 {"message":"Not Found"}
```
Run curl where the API's port is reachable (see Known gaps).

### Terraform (what we applied, trimmed)
```hcl
resource "aws_apigatewayv2_api" "http" {
  name          = "hello-http"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "fn" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fn.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "r" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "GET /hello"
  target    = "integrations/${aws_apigatewayv2_integration.fn.id}"
}

resource "aws_apigatewayv2_stage" "s" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_lambda_permission" "api" {
  statement_id  = "api"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}
```
The function answered `{ statusCode: 200, body: JSON.stringify({ path: e.rawPath || e.path }) }`. Add `apigatewayv2 = "https://127.0.0.1:9297"` (and `lambda`) to the provider's `endpoints`.

## 5. In the console
- **Architecture designer:** the **API Gateway HTTP API** kind (`api`). Options: the throttling rate (1–10,000 requests a second, default 100) and burst (0–5,000, default 50).
  - **Connections:** an API **invokes** functions.
  - **Its Terraform:** the API (HTTP, tagged `Name`), a `$default` stage with auto deploy and the throttling as its default route settings, and, for each function, an `AWS_PROXY` integration (payload format 2.0) and a Lambda permission for `apigateway.amazonaws.com`. The first function answers the `$default` route; each other one answers `ANY /<its name>` and `ANY /<its name>/{proxy+}`. The outputs give the API's URL.
  - **Checks:** an API needs a function.
  - A parameter can hold an API's URL.
- **Resources by tag:** both APIs read HTTP APIs with `GetApis` (tags come with each API), since the tagging API leaves them out. An API's ID is its API ID; its ARN is `arn:aws:apigateway:<region>::/apis/<id>`.
- **Diagram:** an **invokes** line from the API to each function a route's integration calls (`GetRoutes`, `GetIntegrations`). The `$default` route's line says "invokes"; others name their path ("invokes /orders").
- **Open as a design:** the API's fact is its endpoint and the throttling of its `$default` stage. Without that stage or its throttling, the design throttles at 100 requests a second (burst 50), with a note. Integrations become connections, the `$default` route's first. A parameter whose value is the API's URL refers to it.
- **Cost tab:** per use: HTTP API requests (counted per 512 KB).

## 6. Practical rules
1. Use the emulator to check routes, integrations and what your function receives and answers.
2. Trust the emulator's CA certificate for the endpoint, as for the emulator itself.
3. Test throttling and authorizers on AWS until they are measured.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [HTTP APIs in the API Gateway developer guide](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html), [Lambda proxy integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html)
- Our probe scripts (AWS CLI v2, curl, Terraform), 2026-12-04
