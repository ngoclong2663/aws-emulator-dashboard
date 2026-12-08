# Amazon API Gateway in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04 and 2026-12-08) in Docker on macOS, with the AWS CLI v2, curl, Python and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. API Gateway, in one minute
API Gateway puts an HTTPS endpoint in front of your code. It has three kinds of API: **REST APIs** (the first, with the most features), **HTTP APIs** (simpler, cheaper, faster) and **WebSocket APIs**. These notes cover HTTP and REST APIs.

**HTTP APIs** (the API Gateway **v2** API):
- A **route** matches a method and a path: its **route key**, such as `GET /hello` or `ANY /orders/{proxy+}`. `$default` matches whatever no other route does.
- A route sends the request to an **integration**. A Lambda proxy integration (`AWS_PROXY`) calls a function with the whole request (payload format 2.0 or 1.0) and returns what the function answers. An HTTP proxy integration forwards it to a URL.
- A route can have an **authorizer**: a **JWT** authorizer (an issuer and audiences, such as a Cognito user pool, and scopes per route) or a **Lambda** authorizer (a function that says yes or no).
- A **stage** publishes the API. The `$default` stage serves the API at the root of its URL; with **auto deploy**, every change goes live at once. A stage has **throttling** (a rate in requests a second and a burst; past them, 429), per-route settings, **access logs** and **stage variables**.
- **CORS** is a setting of the API.

**REST APIs** (the v1 API):
- A tree of **resources** (`/orders`, `/orders/{id}`), each with **methods** (`GET`, `ANY`). A method has an authorization type, "API key required" and an **integration** (Lambda proxy, HTTP, mock, AWS service).
- Changes go live only when you **deploy** the API to a **stage**. A stage has **method throttling** and stage variables.
- **Authorizers**: TOKEN or REQUEST (Lambda) and Cognito user pools. A **resource policy** can allow or deny callers.
- **API keys** and **usage plans**: a plan has a throttle and a **quota** (calls a day, week or month), the API stages it covers and its keys. A method that needs a key refuses calls without one in a plan.

The function must allow `apigateway.amazonaws.com` to call it (a Lambda permission). On AWS the endpoint is `https://<api-id>.execute-api.<region>.amazonaws.com[/<stage>]`.

## 2. How the API works
REST with JSON bodies. An API is addressed by its **ID**.

**HTTP APIs** (CLI: `apigatewayv2`; Terraform endpoint: `apigatewayv2`):

| Group | Operations |
|---|---|
| APIs | `CreateApi`, `GetApis`, `GetApi`, `UpdateApi` (CORS), `DeleteCorsConfiguration`, `DeleteApi` |
| Routes | `CreateRoute`, `GetRoutes`, `UpdateRoute` (authorization, scopes), `DeleteRoute` |
| Integrations | `CreateIntegration`, `GetIntegrations`, `UpdateIntegration`, `DeleteIntegration` |
| Authorizers | `CreateAuthorizer` (`JWT`, `REQUEST`), `GetAuthorizers`, `UpdateAuthorizer`, `DeleteAuthorizer` |
| Stages and deployments | `CreateStage`, `UpdateStage` (`DefaultRouteSettings`, `RouteSettings`, `AccessLogSettings`, `StageVariables`), `DeleteRouteSettings`, `DeleteAccessLogSettings`, `DeleteStage`, `CreateDeployment`, `GetDeployments` |
| Tags | `TagResource`, `UntagResource`, `GetTags` |

**REST APIs** (CLI: `apigateway`; Terraform endpoint: `apigateway`):

| Group | Operations |
|---|---|
| APIs | `CreateRestApi`, `GetRestApis`, `GetRestApi` (with `policy`), `DeleteRestApi`, `ImportRestApi`, `GetExport` |
| Resources and methods | `CreateResource`, `GetResources` (`embed=methods`), `PutMethod`, `PutIntegration`, `UpdateMethod` |
| Stages and deployments | `CreateDeployment`, `GetDeployments`, `GetDeployment` (`embed=apisummary` lists the deployed methods), `GetStages`, `UpdateStage` (patch operations, such as `/*/*/throttling/rateLimit`) |
| Authorizers | `CreateAuthorizer` (`TOKEN`, `REQUEST`, `COGNITO_USER_POOLS`), `GetAuthorizers`, `TestInvokeAuthorizer` |
| API keys and usage plans | `CreateApiKey`, `GetApiKeys`, `GetApiKey` (`includeValue`), `UpdateApiKey`, `DeleteApiKey`, `CreateUsagePlan`, `GetUsagePlans`, `UpdateUsagePlan`, `CreateUsagePlanKey`, `DeleteUsagePlanKey`, `DeleteUsagePlan`, `GetUsage` |
| Testing | `TestInvokeMethod` |

**Both:** `AddPermission` (Lambda) for `apigateway.amazonaws.com`, with the API's ARN as the source.

## 3. What AWS Emulator gives you
- **APIs really answer HTTPS and run your functions**, with throttling, authorizers, CORS, API keys and usage plans.
- **Call them on the emulator's main port**: `https://127.0.0.1:<port>/_aws/execute-api/<api-id>/<path>` for an HTTP API's `$default` stage, `…/<api-id>/<stage>/<path>` for a named stage or a REST API.

### Measured behaviour: HTTP APIs

| Area | Result (measured) |
|---|---|
| Terraform | `aws_apigatewayv2_api` (`protocol_type = "HTTP"`), `aws_apigatewayv2_integration` (`AWS_PROXY`, payload format 2.0, a Node.js 22 function), `aws_apigatewayv2_route` (`GET /hello`), `aws_apigatewayv2_stage` (`$default`, auto deploy) and `aws_lambda_permission` apply, re-plan with **no changes**, and destroy. Each took under a second (the function 5 s) |
| **Endpoint** | `GetApis` and Terraform's `api_endpoint` return `https://127.0.0.1:<random port>/_aws/execute-api/<api-id>`, on a port that isn't published, so it can't be reached from the Mac. **The same path on the emulator's main port works** |
| A route | `GET /items/{id}`, Lambda proxy, payload 2.0: the event has `routeKey`, `rawPath`, `rawQueryString`, `pathParameters`, `requestContext.stage`, `http.method`, `sourceIp`. The function's status and headers come back |
| Route matching | Unknown path or method: **404** `{"message":"Not Found"}`. `ANY /files/{proxy+}` gets `proxy: a/b/c`; `$default` catches the rest |
| **Lambda permission** | Without one: **500** `{"message":"Internal Server Error"}`, as on AWS. The emulator checks the permission's source ARN. With `AddPermission` for `apigateway.amazonaws.com` and `<api ARN>/*`: 200 |
| Function answers | A function that raises: 500. A plain dict or text with payload 2.0: 200 with that body (AWS's inference). With payload 1.0, a malformed answer: 500 |
| **Throttling** | Stage default rate 1, burst 1: `200 429 429 429 429`, then 200 after 2 s. A rate of 0 refuses everything: 429 `{"message":"Too Many Requests"}`. Per-route settings override the stage's. `DefaultRouteSettings` with only `DetailedMetricsEnabled: false` clears the stage's throttle |
| **Lambda authorizer** | REQUEST, payload 2.0, simple answers: no identity source **401** `Unauthorized`; `isAuthorized: false` **403** `Forbidden`; true 200, with its `context` in `requestContext.authorizer.lambda`. The authorizer runs before throttling (a call without the header gets 401, not 429) |
| **JWT authorizer** | With a Cognito user pool: no token 401; a real id or access token 200, with the claims in `requestContext.authorizer.jwt`; wrong audience 401; another pool (issuer) 401; expired 401; a required scope that the token lacks **403**. The token's `iss` is `https://127.0.0.1:<port>/<pool-id>`; the authorizer accepts the AWS form `https://cognito-idp.<region>.amazonaws.com/<pool-id>` for it. `UpdateAuthorizer` refuses an issuer without a discovery endpoint ("Issuer must have a valid discovery endpoint…") |
| **CORS** | A preflight from an allowed origin gets the `access-control-allow-*` headers and max age; another origin gets none. A simple request from the allowed origin gets `access-control-allow-origin` |
| Named stage | `prod` without auto deploy: 404 until the first deployment, then 200, with `stageVariables` in the event |
| Stage variables | `UpdateStage` replaces the whole map; `{}` clears it. An empty value is refused |
| **Access logs** | `AccessLogSettings` to a log group with `$context.requestId $context.routeKey $context.status` wrote `fe3ae5fe3dc292d5 GET /items/{id} 200` |
| HTTP proxy | To a URL on the emulator itself, it proxies |
| Errors | `NotFoundException` "Invalid API identifier specified 000000000000:nope123"; `ConflictException` "Route with key GET /items/{id} already exists for this API" and "Cannot delete Integration because it is referenced by the following Routes…"; `BadRequestException` for a malformed route key |
| Tags | Come with each API in `GetApis`. The tagging API doesn't find HTTP APIs ([tagging.md](tagging.md)) |

### Measured behaviour: REST APIs

| Area | Result (measured) |
|---|---|
| Lambda proxy | `/orders/{id}`: the event has `resource`, `path`, `pathParameters`, `stageVariables`, `requestContext.stage` |
| Mock | A mock integration with a mapping template answered `{"orders": [], "stage": "dev"}` |
| Unknown path or method | **403** `{"message":"Missing Authentication Token"}`, as on AWS |
| **Deployments** | A new `/ping` gave 403 until `CreateDeployment`, then 200. Turning on "API key required" also waits for a deployment. `GetDeployment` with `embed=apisummary` lists each deployed method with its `apiKeyRequired` and `authorizationType` |
| **API keys and usage plans** | A method with `apiKeyRequired`: no key 403, a key in no plan 403, a wrong key 403. A key in a plan with a quota of 3 a day: `200 200 200 429 429` (`Limit Exceeded`). `GetUsage` counts only the calls that got through, so it stops at the quota |
| Usage plan delete | Refused while the plan has API stages ("Cannot delete Usage Plan … because there are API Stages associated with it"): remove them with `UpdateUsagePlan` first |
| **Method throttling** | On the stage, `*/*` rate 1 and burst 1: `200 429 429 429`. **A rate or burst of 0 doesn't throttle at all** here (on AWS it refuses every call). The patch `remove /*/*` clears it |
| Authorizers | TOKEN: none 401, Deny 403, Allow 200; `TestInvokeAuthorizer` works. Cognito: none 401, a real id token 200, a bad token 401 |
| Resource policy | A policy that denies `execute-api:Invoke` gives 403 after a deployment |
| `TestInvokeMethod` | Returns the full execution log for a Lambda proxy method (no deployment needed); for a mock method it answered 500 |
| Import and export | `GetExport` (OAS 3.0), `ExportApi`, `ImportApi` and `ImportRestApi` work. WebSocket APIs can be created (`wss://127.0.0.1:<port>`) |
| Errors | `NotFoundException` "Invalid API identifier specified…", "Invalid stage identifier specified"; `ConflictException` "Another resource with the same parent already has this name" |
| Tags | `TagResource` works, and `GetRestApi` returns them. The tagging API doesn't find REST APIs |

### Differences from AWS
1. **A JWT authorizer doesn't check the signature**: a token with a bad signature, or forged with a made-up key ID, passes (200). A 200 here doesn't prove that a token is valid.
2. **A Lambda authorizer's function is called without a permission.** On AWS, without one, callers get 500.
3. **An HTTP API's named stage serves routes added after its last deployment** (on AWS they wait for a deployment).
4. **An HTTP proxy to an outside URL** (`https://httpbin.org/get`) answers **307** with `location:` that URL, so the caller goes there itself.
5. **A REST method throttle of 0 doesn't throttle.** Use a rate of 1 and a burst of 1 to see 429.
6. The endpoint `GetApis` returns isn't reachable from the Mac; the main port is.

### Known gaps
- Not measured: IAM authorization, custom domains, VPC links, private APIs, AWS service integrations, request validation, caching, canary stages and WebSocket messages.
- A Lambda function that was called keeps memory in the emulator after it is deleted: see [lambda.md](lambda.md), and test on a separate emulator.
- Everything is in memory: APIs disappear when the emulator stops.

## 4. Using it

### AWS CLI and curl (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
ID=$(aws apigatewayv2 get-apis --query 'Items[0].ApiId' --output text)
API=https://127.0.0.1:9297/_aws/execute-api/$ID              # the main port, not get-apis's endpoint
curl -sS --cacert ~/.aws/emulator/9297/ca.pem $API/hello     # 200, the function's answer
curl -sS --cacert ~/.aws/emulator/9297/ca.pem $API/nope      # 404 {"message":"Not Found"}

# Throttle the $default stage to one request a second
aws apigatewayv2 update-stage --api-id $ID --stage-name '$default' \
  --default-route-settings ThrottlingRateLimit=1,ThrottlingBurstLimit=1

# A REST API's stage, with an API key
REST=https://127.0.0.1:9297/_aws/execute-api/<rest-api-id>/dev
curl -sS --cacert ~/.aws/emulator/9297/ca.pem -H "x-api-key: $KEY" $REST/orders
```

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
- **API Gateway** (epic 23): `/apigateway` lists HTTP and REST APIs with their type, ID and URL on the emulator's main port (WebSocket APIs are listed without one); create or delete an HTTP API (name, description, a `$default` stage with auto deploy, CORS). Nav: APIs, then REST APIs: API keys and Usage plans.
  - **An HTTP API's page** (`/apigateway/http?id=`): details (the main-port URL and the one `GetApis` gives, CORS); **Send a request**; routes with their integration, authorizer and scopes (create, edit, delete); integrations (Lambda proxy with payload version and timeout, or HTTP proxy with URL and method; delete is refused while a route uses one, naming the routes); authorizers (JWT with issuer and audiences, or Lambda REQUEST with simple answers and a cache TTL); stages (auto deploy, default and per-route throttling, access logs to a log group, variables; create, edit, deploy, delete) and deployments; **Functions it calls**, each with whether its policy lets this API call it and an "Allow API Gateway to call it" button (`AddPermission` with the source ARN `<api ARN>/*`).
  - **A REST API's page** (`/apigateway/rest?id=`): details; **Send a request**; resources and methods as a tree, each method with its authorization, "API key required" and integration; stages with their deployment, variables, method throttling (edit or remove the `*/*` throttle) and Deploy; usage plans for its stages; authorizers; resource policy; functions it calls. Resources and methods are read-only (make them with the CLI or Terraform).
  - **Send a request:** a stage, a method and path (with "Fill from" buttons for each route or method), query, headers and a body. The console's server calls the main port and shows the reply (status, time, headers, body), a verdict, and the checks in the order the emulator runs them:
    - HTTP: stage (deployed yet?), CORS preflight, the matching route (or why none matched: 404), authorizer (the identity source; a JWT's issuer, audience, expiry and scopes, with a note that the signature isn't checked here; a Lambda authorizer's permission, as information), throttling (the route's or the stage's), integration and the Lambda permission, the function's log lines for this call, and CORS for the origin.
    - REST: stage, the matching method and whether the stage's deployment has it (else 403 Missing Authentication Token), resource policy, API key (in the deployment, not the method's current setting; the key, its plan and its calls against the quota), throttling (a 0 throttle is information, since the emulator doesn't apply it), authorizer and integration.
  - **API keys** (`/apigateway/api-keys`): name, status, value (shown on request), usage plans; create, enable or disable, delete.
  - **Usage plans** (`/apigateway/usage-plans`): throttle, quota (a day, week or month), the API stages it covers and its keys; create, edit, delete (its stages are removed first, since the emulator refuses otherwise); **Usage** shows each key's calls over the last seven days.
  - Home counts APIs; *Resources by tag* links to both kinds of API page.
  - **Course:** unit 10's API Gateway lesson has two Try its: an HTTP API in front of `course-hello` (500 without the permission, allow it, 200, then a throttle of one request a second and 429), and a REST API whose method needs an API key (403, then a key in a usage plan with a quota of 3 a day: 200 three times, then 429).
- **Architecture designer:** the **API Gateway HTTP API** kind (`api`). Options: the throttling rate (1–10,000 requests a second, default 100) and burst (0–5,000, default 50).
  - **Connections:** an API **invokes** functions.
  - **Its Terraform:** the API (HTTP, tagged `Name`), a `$default` stage with auto deploy and the throttling as its default route settings, and, for each function, an `AWS_PROXY` integration (payload format 2.0) and a Lambda permission for `apigateway.amazonaws.com`. The first function answers the `$default` route; each other one answers `ANY /<its name>` and `ANY /<its name>/{proxy+}`. The outputs give the API's URL.
  - **Checks:** an API needs a function.
  - A parameter can hold an API's URL.
- **Resources by tag:** both APIs read HTTP APIs with `GetApis` and REST APIs with `GetRestApis` (tags come with each API), since the tagging API leaves them out. An API's ID is its API ID; its ARN is `arn:aws:apigateway:<region>::/apis/<id>` or `arn:aws:apigateway:<region>::/restapis/<id>`.
- **Diagram:** an **invokes** line from the API to each function a route's integration calls (`GetRoutes`, `GetIntegrations`). The `$default` route's line says "invokes"; others name their path ("invokes /orders").
- **Open as a design:** the API's fact is its endpoint and the throttling of its `$default` stage. Without that stage or its throttling, the design throttles at 100 requests a second (burst 50), with a note. Integrations become connections, the `$default` route's first. A parameter whose value is the API's URL refers to it.
- **Cost tab:** per use: HTTP API requests (counted per 512 KB).

## 6. Practical rules
1. Call an API on the emulator's main port: `https://127.0.0.1:<port>/_aws/execute-api/<api-id>[/<stage>]/<path>`.
2. Trust the emulator's CA certificate for the endpoint, as for the emulator itself.
3. Use the emulator to check routes, integrations, Lambda permissions, throttling, CORS, authorizer answers, API keys and quotas, and what your function receives and answers.
4. Don't trust a JWT 200 here: test token validation (signatures) on AWS.
5. Give an authorizer's function its Lambda permission even though the emulator doesn't need it: AWS does.
6. Deploy a REST API after every change, and an HTTP API's named stage too, as on AWS, even where the emulator doesn't wait.
7. To see a REST throttle refuse calls, use a rate of 1 and a burst of 1, not 0.
8. Read `GetUsage` as the calls that got through, not every call a key made.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [HTTP APIs in the API Gateway developer guide](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html), [Lambda proxy integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html), [JWT authorizers](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html)
- [REST APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-rest-api.html), [usage plans and API keys](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-usage-plans.html), [throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)
- Our probe scripts (AWS CLI v2, curl, Python, Terraform), 2026-12-04 and 2026-12-08
