# Epic 23: API Gateway pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-08) |
| **Goal** | A developer or learner can see their HTTP and REST APIs, send a request to one from the console and find out what decided the answer (route, authorizer, throttle, API key, permission, function), and change the parts that the exam asks about: routes, integrations, authorizers, stages, throttling, API keys and usage plans |
| **Depends on** | Epic 14 (Lambda: the functions behind a route, and their permissions), Epic 21 (CloudWatch: access logs), Epic 16 (resources by tag already reads HTTP APIs), Epic 17 (the designer's API kind), Epic 12 (navigation), Epic 18 (unit 10 of the course) |
| **Background** | The probe below and [docs/aws-emulator/apigateway.md](../../docs/aws-emulator/apigateway.md) |

## Why
Unit 10 (serverless) asks about API Gateway in almost every exam: REST against HTTP APIs, stages and deployments, throttling and usage plans with API keys, Lambda and Cognito authorizers, CORS, and Lambda proxy integrations. Its lesson has **no Try it**, because the console has no API Gateway page. APIs are only seen in the designer and in resources by tag.

Today's probe shows the emulator is **faithful here, and reachable**:
- An API answers on the emulator's **main port**, at `https://127.0.0.1:<port>/_aws/execute-api/<api-id>/…`. The console's server can send it a request with no tunnel. CloudFront needed one (epic 20).
- The real Lambda function runs, with AWS's event (payload 2.0 and 1.0).
- Without the Lambda permission, the call fails with a 500, as on AWS.
- Throttling, Lambda and JWT authorizers, CORS, named stages, deployments and access logs behave as on AWS.
- REST APIs work too:
  - Lambda proxy and mock integrations, with mapping templates.
  - Changes wait for a deployment, as on AWS.
  - API keys and usage plans work, with throttle and quota.
  - TOKEN and Cognito authorizers, method throttling and a deny in the resource policy all work.

"Why did my call get 403?" has six different answers in API Gateway. A page that sends the request and names the cause is what the CLI can't give.

The probe also found three places where the emulator differs from AWS, and the page must say so:
- The JWT authorizer doesn't check the token's signature.
- An HTTP API's named stage serves new routes without a new deployment.
- An HTTP proxy integration to an outside URL answers with a redirect.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The doc** | **Yes, first** | Update `apigateway.md` with the facts below: REST APIs, the main-port URL, and the "Not measured" lines that are now measured |
| **M1: See** | **Yes** | **APIs:** HTTP and REST in one list (name, type, ID, endpoint, created). **An HTTP API:** routes (key, integration, authorization), integrations (type, target, payload version), authorizers, stages (auto deploy, throttling, route settings, access logs, variables), deployments, CORS. **A REST API:** the resource tree with its methods (authorization, API key required, integration), authorizers, stages (deployment, variables, method throttling), deployments, resource policy. Each Lambda target links to epic 14's function page; access logs link to epic 21's log group. Navigation, search, home count, the tag page's link |
| **M2: Send a request and explain** | **Yes** | **Send a request:** method, path, query, headers (Authorization, `x-api-key`, Origin), body, and stage. The console's server calls the API on the emulator's main port, then shows the status, headers, body and time. **Why this answer:** which route or resource and method matched, and why; then each check in AWS's order, with its result: API key and usage plan, authorizer, throttle (the stage's or the route's), resource policy, the deployment, the Lambda permission, and the function's answer. A Lambda function's error and a malformed answer are told apart. The emulator's differences are shown where they apply |
| **M3: Change state** | **Yes** | **HTTP API:** create and delete an API; routes (key checked as AWS does); integrations (Lambda proxy with payload version, HTTP proxy); attach an authorizer (Lambda with simple answers, JWT); stages (auto deploy, throttling for the stage and per route, access logs, variables); deploy; CORS. **"Allow API Gateway to call this function"** adds the Lambda permission for the API's ARN. **REST API:** deploy to a stage, method throttling, and **API keys and usage plans** (create a key, a plan with throttle and quota, attach both, see the usage) |
| **M4: The course** | **Yes** | Try it steps in unit 10's `api-gateway.md`: an HTTP API in front of the Lambda lesson's function, from a 500 without the permission to a 200, then a 429 at one request a second; a REST API whose method needs an API key, refused without the key, served with it, and stopped at its quota |
| REST API editing (resources, methods, integrations, mapping templates) | **No, see only** | REST APIs are mostly made with Terraform or OpenAPI. The exam asks what they can do, not how to click them. M1 shows them, M2 calls them, and M3 deploys them and covers keys and plans |
| Import and export OpenAPI | **Maybe, later** | Both work (measured). Export is a small download; import is a form. Neither is on the exam |
| Cognito user pools | **No, a later epic** | Cognito works: real RS256 tokens, JWKS, `USER_PASSWORD_AUTH`. Pages for pools, users and sign-in are a separate epic. Here, M2 accepts a token pasted into the Authorization header, and the Try its use a Lambda authorizer and API keys, which need no Cognito |
| WebSocket APIs, custom domains, caching, canary releases, VPC links | **No** | Not probed (WebSocket APIs can be created); they are minor on the exam, and the lesson covers them |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-08)
| Fact | Design impact |
|---|---|
| **An API answers on the emulator's main port**: `https://127.0.0.1:9397/_aws/execute-api/<api-id>/<path>` reaches an HTTP API's `$default` stage, `…/<api-id>/<stage>/<path>` a named stage or a REST API's stage. The endpoint that `GetApis` returns (`https://127.0.0.1:<random port>/_aws/execute-api/<id>`) is on a port that isn't published, so it can't be reached from the Mac | M2 calls the main port from the console's server, for both APIs. The page shows both URLs and says which one works from the Mac |
| HTTP API, `GET /items/{id}`, Lambda proxy, payload 2.0: event with `routeKey`, `rawPath`, `rawQueryString`, `pathParameters`, `requestContext.stage`, `http.method`, `sourceIp`. The function's status and headers come back (`x-p23: yes`) | M2 shows what the function received when the function returns its event; the Try it's function returns it |
| **Without the Lambda permission: 500** `{"message":"Internal Server Error"}`, as on AWS; with `AddPermission` for `apigateway.amazonaws.com` and the API's ARN: 200 | M2 names the missing permission (reading the function's policy); M3's "Allow API Gateway to call this function" adds it |
| Unknown path or method on an HTTP API: 404 `{"message":"Not Found"}`. `ANY /files/{proxy+}` gets `proxy: a/b/c`; `$default` catches the rest | M2 works out the matching route as AWS does (exact key, then the most specific path, then `{proxy+}`, then `$default`) and says why |
| A function that raises: 500. A function that returns a plain dict or text with payload 2.0: 200 with that body (AWS's inference). With payload 1.0, a malformed answer: 500 | M2 tells a function error from a malformed answer, by calling the function's log (epic 14) |
| **Throttling**: stage default rate 1, burst 1 → `200 429 429 429 429`, then 200 after 2 s. Per-route settings (`RouteSettings`) override the stage's: rate 0 → 429 `{"message":"Too Many Requests"}` | M2 names the throttle that applied, the route's or the stage's |
| **Lambda authorizer** (REQUEST, payload 2.0, simple answers): no header 401 `Unauthorized`, `isAuthorized: false` 403 `Forbidden`, true 200, with its `context` in `requestContext.authorizer.lambda` | M2 tells 401 (no identity source) from 403 (authorizer said no) |
| **JWT authorizer** with a Cognito user pool: no token 401; a real id or access token 200, with the claims in `requestContext.authorizer.jwt`; wrong audience 401; a token from another pool (issuer) 401; an expired token 401; a required scope that the token lacks 403. **A token with a bad signature, or forged with a made-up key ID, passes (200)**: the emulator doesn't check signatures. The token's `iss` is `https://127.0.0.1:<port>/<pool-id>`, and the authorizer accepts the AWS issuer form `https://cognito-idp.<region>.amazonaws.com/<pool-id>` for it. `UpdateAuthorizer` refuses an issuer without a discovery endpoint ("Issuer must have a valid discovery endpoint…") | M2 checks the claims it can see (issuer, audience, expiry, scopes) and says that the signature isn't checked here, so a 200 isn't proof that the token is valid |
| **CORS**: a preflight from an allowed origin gets the `access-control-allow-*` headers and max age; another origin gets none; a simple request from the allowed origin gets `access-control-allow-origin` | M2's Origin header shows the CORS answer |
| **Named stage on an HTTP API** (`prod`, auto deploy off): 404 until the first deployment, then 200, with `stageVariables`. **A route added afterwards is served without a new deployment** (on AWS it waits for one) | M2 says so when a stage without auto deploy serves a route newer than its deployment |
| **Access logs**: `AccessLogSettings` to a log group with `$context.requestId $context.routeKey $context.status` wrote `fe3ae5fe3dc292d5 GET /items/{id} 200` | M1 links the stage to its log group; M2 can show the line for its request |
| **HTTP proxy integration**: to a URL on the emulator itself, it proxies; **to an outside URL (`https://httpbin.org/get`) it answers 307 with `location:` that URL**, so the caller goes there itself | M2 says so for an outside URL |
| **REST API, Lambda proxy**: `/orders/{id}` → the event has `resource`, `path`, `pathParameters`, `stageVariables`, `requestContext.stage`. **Mock** integration with a mapping template answered `{"orders": [], "stage": "dev"}` | M1 shows the resource tree; M2 calls both kinds |
| REST API unknown path or method: 403 `{"message":"Missing Authentication Token"}`, as on AWS (a classic exam trap) | M2 explains that this 403 means "no such resource or method" |
| **REST API changes wait for a deployment**: a new `/ping` gave 403 until `CreateDeployment`, then 200 | M2 says when a method isn't in the stage's deployment yet; M3 has "Deploy" |
| **API keys and usage plans**: a method with `apiKeyRequired`: no key 403, a key not in a plan 403, a wrong key 403; a key in a plan with quota 3 a day → `200 200 200 429 429`; `GetUsage` counts the calls | M2 names the key and the plan; M3 manages keys and plans and shows the usage |
| **TOKEN authorizer**: none 401, Deny 403, Allow 200; `TestInvokeAuthorizer` works. **Cognito authorizer**: none 401, real id token 200, bad token 401 | M1 lists REST authorizers; M2 tells their answers apart |
| **Method throttling** on the stage (`*/*`, rate 1, burst 1): `200 429 429 429`. A **resource policy** that denies `execute-api:Invoke` gives 403 after a deployment | M2 names the method throttle and the resource policy |
| `TestInvokeMethod` returns the full execution log for a Lambda proxy method (no deployment needed); for a mock method it answered 500 | Not used: M2 calls the deployed stage instead, which works for both |
| Export (`GetExport` OAS 3.0, `ExportApi`) and import (`ImportApi`, `ImportRestApi`) work. WebSocket APIs can be created (`wss://127.0.0.1:<port>`) | Out of scope (see the recommendation) |
| Errors: `NotFoundException` "Invalid API identifier specified 000000000000:nope123" (both); `ConflictException` "Route with key GET /items/{id} already exists for this API", "Cannot delete Integration because it is referenced by the following Routes…", "Another resource with the same parent already has this name"; `BadRequestException` for a malformed route key | The new error codes below |
| Tags work on REST APIs (`TagResource`, `tags` in `GetRestApi`); HTTP APIs carry tags in `GetApis` (epic 16). The tagging API finds neither | Resources by tag also reads REST APIs, as it reads HTTP APIs |

## Scope
- **M0:** update `apigateway.md`: the main-port URL, REST APIs (resources, methods, mock and Lambda proxy, deployments, API keys and usage plans, authorizers, resource policy), throttling, authorizers, CORS, stages, access logs, HTTP proxy, the three differences from AWS, the error texts, and the practical rules (call the main port; don't trust a JWT 200 here).
- **M1:** APIs list (both kinds). HTTP API page: summary (endpoint on the main port, CORS); routes with their integration and authorization; integrations; authorizers; stages with throttling, route settings, access logs and variables; deployments. REST API page: resources as a tree, each method with authorization, API key required and integration; authorizers; stages with their deployment, variables and method settings; deployments; resource policy; the API keys and usage plans attached to its stages.
- **M2:** "Send a request" on both pages, with presets from the routes or methods. The server sends it to the main port, then explains: the matched route or method (or why none matched, with the 404 or 403 that AWS gives); the API key and plan; the authorizer (its type and identity source, and the JWT claims it can see); throttling; resource policy; whether the stage's deployment has the method; the Lambda permission (the function's policy); the function's answer and, for an error, the last lines of its log.
- **M3:** HTTP API: create and delete; routes; Lambda proxy and HTTP proxy integrations; authorizers (Lambda REQUEST with simple answers, JWT) and attaching them to routes with scopes; stages (auto deploy, default and per-route throttling, access logs, variables); deploy; CORS; "Allow API Gateway to call this function". REST API: deploy to a stage, method throttling on a stage, API keys (create, enable, disable, delete; the value shown on request), usage plans (throttle, quota, API stages, keys) and their usage.
- **M4:** Unit 10 Try its in `api-gateway.md`: (1) an HTTP API with `GET /hello` to the Lambda lesson's function `course-hello`: send a request and get 500, read why (no permission), allow it, get 200 and the event; set the stage's throttling to one request a second and get 429. (2) A REST API (made with the CLI in the step, since REST editing is out of scope) whose method needs an API key: 403 without it, a key and a usage plan with a quota of 3 a day made in the console, 200 three times, then 429.

## User stories
- **AG-1:** See every HTTP and REST API with its routes or resources, integrations, authorizers and stages.
- **AG-2:** Send a request to an API from the console, and find out what decided the answer.
- **AG-3 (M3):** Build an HTTP API in front of a function: routes, integrations, authorizers, stages, throttling, CORS, and the Lambda permission.
- **AG-4 (M3):** Protect a REST API with API keys and a usage plan, and deploy it.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/apigateway/apis` | `GetApis`, `GetRestApis` |
| GET | `/apigateway/http/detail?id=` | `GetApi`, `GetRoutes`, `GetIntegrations`, `GetAuthorizers`, `GetStages`, `GetDeployments` |
| GET | `/apigateway/rest/detail?id=` | `GetRestApi`, `GetResources` (with methods), `GetAuthorizers`, `GetStages`, `GetDeployments`, `GetUsagePlans` (for its stages) |
| POST | `/apigateway/request` (`{ id, kind, stage, method, path, query, headers, body }`) | An HTTPS call to the emulator's main port; then the reads the explanation needs: the API's detail, `GetPolicy` (Lambda), `GetUsagePlans`, `GetApiKeys`, `FilterLogEvents` (the function's log) |
| PUT, DELETE | `/apigateway/http` (M3) | `CreateApi`, `CreateStage` (`$default`, auto deploy), `UpdateApi` (CORS), `DeleteCorsConfiguration`, `DeleteApi` |
| DELETE | `/apigateway/rest` (M3) | `DeleteRestApi` |
| PUT, DELETE | `/apigateway/http/routes` (M3) | `CreateRoute`, `UpdateRoute` (authorization, scopes), `DeleteRoute` |
| PUT, DELETE | `/apigateway/http/integrations` (M3) | `CreateIntegration`, `UpdateIntegration`, `DeleteIntegration` |
| PUT, DELETE | `/apigateway/http/authorizers` (M3) | `CreateAuthorizer`, `UpdateAuthorizer`, `DeleteAuthorizer` |
| PUT, DELETE | `/apigateway/http/stages` (M3) | `CreateStage`, `UpdateStage`, `DeleteRouteSettings`, `DeleteStage` |
| POST | `/apigateway/deploy` (`{ id, kind, stage }`, M3) | `CreateDeployment` (both APIs) |
| POST | `/apigateway/permission` (`{ id, functionName }`, M3) | `AddPermission` (Lambda) |
| PUT | `/apigateway/rest/stages` (M3; method throttling) | `UpdateStage` (patch operations) |
| GET, PUT, DELETE | `/apigateway/keys` (M3) | `GetApiKeys`, `GetUsagePlans` (each key's plans), `CreateApiKey`, `UpdateApiKey`, `DeleteApiKey` |
| GET | `/apigateway/keys/value?id=` (M3; the value, on request) | `GetApiKey` (`includeValue`) |
| GET, PUT, DELETE | `/apigateway/usage-plans` (M3), and `GET /apigateway/usage-plans/usage?id=` | `GetUsagePlans`, `CreateUsagePlan`, `UpdateUsagePlan`, `CreateUsagePlanKey`, `DeleteUsagePlanKey`, `DeleteUsagePlan` (after removing its API stages, which the emulator requires), `GetUsage` (seven days) |

New error codes:
- 404: `API_NOT_FOUND`, `ROUTE_NOT_FOUND`, `INTEGRATION_NOT_FOUND`, `AUTHORIZER_NOT_FOUND`, `STAGE_NOT_FOUND`, `KEY_NOT_FOUND`, `PLAN_NOT_FOUND`.
- 409: `ROUTE_EXISTS`, `STAGE_EXISTS`, `INTEGRATION_IN_USE` (AWS's message names the routes).
- Other refusals come as 400 `AWS_VALIDATION_ERROR` with AWS's message.

**SDKs:**
- HTTP APIs: both APIs already have a client (`@aws-sdk/client-apigatewayv2`, `aws-sdk-apigatewayv2`, used by resources by tag).
- REST APIs need `@aws-sdk/client-api-gateway` and `aws-sdk-apigateway`. The Rust crate is new: build it once with `-j 1`, with the test servers stopped.
- The request itself is a plain HTTPS call with the emulator's CA certificate, which both servers already trust.

## Build plan
1. M0 doc.
2. M1 and M2:
   - The Next.js server and routes come first, then pages under a new "API Gateway" service.
   - Then the Rust API (a background agent, as for epics 19 to 22) and parity steps.
   - Parity compares configurations and the explanation, not timings. Throttling depends on time, so parity runs at a rate of 0, which always refuses.
3. M3, then M4's Try it steps. Each is run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them, one at a time:
   - no Lambda permission;
   - a function that raises;
   - a throttle of 0 on the stage, then on the route;
   - a Lambda authorizer that says no, and a missing identity source;
   - a JWT with the wrong audience, then a forged signature;
   - a REST method that isn't deployed yet;
   - a missing API key, then a used-up quota;
   - a deny in the resource policy;
   - CORS from another origin.
5. Browser tests, design checks, docs and navigation (epic 12's steps). Test on a separate emulator: every function that was called keeps memory in it (lambda.md).

## What was built (2026-12-08)
- **M0:** `docs/aws-emulator/apigateway.md` now covers HTTP and REST APIs: the main-port URL, routes, integrations, authorizers, stages, throttling, CORS, access logs, deployments, API keys and usage plans, the error texts, six differences from AWS, the console pages and the practical rules. Found during the build:
  - a Lambda authorizer's function is called without a permission (AWS answers 500);
  - a REST method throttle of 0 doesn't throttle (rate 1, burst 1 does);
  - `GetUsage` counts only the calls that got through;
  - `DeleteUsagePlan` is refused while the plan has API stages;
  - the authorizer runs before throttling (401 before 429);
  - turning on "API key required" waits for a deployment, and `GetDeployment` with `embed=apisummary` tells what a stage serves;
  - stage variables are replaced as a whole, and `DefaultRouteSettings` with only `DetailedMetricsEnabled: false` clears an HTTP stage's throttle.
- **M1–M3:**
  - Pages: `/apigateway` (both kinds; create and delete HTTP APIs); `/apigateway/http?id=` (send a request, routes, integrations, authorizers, stages, deployments, functions it calls, details); `/apigateway/rest?id=` (send a request, resources and methods, stages with method throttling and deploy, usage plans, authorizers, resource policy, functions it calls, details); `/apigateway/api-keys` and `/apigateway/usage-plans` (with seven days of usage).
  - The explanation is written by the API, in the order the emulator runs the checks. Each check passes, fails or informs, and the verdict is the failed check that names the reply's status.
    - HTTP: stage, CORS, route, authorizer, throttling, integration and permission, the function's log, CORS origin.
    - REST: stage, method and deployment, resource policy, API key and quota (as deployed), throttling, authorizer, integration.
    - Where the emulator differs (JWT signatures, an authorizer's permission, routes newer than a named stage's deployment, a REST throttle of 0, an HTTP proxy to an outside URL), the check says so.
  - Navigation (API Gateway after Lambda; APIs, then REST APIs: API keys and Usage plans), home count, and *Resources by tag* now reads REST APIs too and links to both pages.
  - Every case in step 4 of the build plan gave its status and named its cause, through the console or the request API.
- Not built: editing a REST API's resources, methods, authorizers or resource policy (use the CLI, Terraform or OpenAPI import); IAM authorization; WebSocket APIs (listed only); custom domains.
- **M4:** unit 10 Try its in `api-gateway.md`:
  - an HTTP API in front of `course-hello`: 500 without the permission, allow it, 200, then a stage throttle of 1 a second (`200 429 429 429 429`) and a route limit of 0 that replaces it;
  - a REST API (made with the CLI) whose method needs an API key: 403, then a key in a usage plan with a quota of 3 a day: 200 three times, then 429, and its usage.

  Both were run on the emulator with the lesson's own steps.
- **Rust:** crate `backend/crates/apigateway`, parity steps in `scripts/api-parity.py` (`epic23`).

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The doc | – | `apigateway.md` holds the facts above |
| M1: See | AG-1 | APIs made by Terraform, the designer or the CLI show with their routes or resources, integrations, authorizers and stages |
| M2: Send a request and explain | AG-2 | Each case in step 4 of the build plan gives its status and names its cause |
| M3: Change state | AG-3, AG-4 | An HTTP API in front of a function, with an authorizer, throttling and CORS, can be built from the console; a REST API can be deployed and protected by an API key and a usage plan |
| M4: The course | – | Unit 10 has Try it steps on these pages, run on the emulator |
