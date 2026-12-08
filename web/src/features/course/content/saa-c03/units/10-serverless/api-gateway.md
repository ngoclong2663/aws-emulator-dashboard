**Amazon API Gateway** is a managed front door for APIs. It receives HTTPS requests, authenticates and throttles them, and passes them to a backend: a Lambda function, an HTTP endpoint, a private service in a VPC, or another AWS service directly. You pay per request (and for caching), with nothing to run.

## Three kinds of API

| | REST API | HTTP API | WebSocket API |
|---|---|---|---|
| For | Full-featured APIs | Simple, low-cost, low-latency proxies to Lambda or HTTP backends | Two-way, long-lived connections: chat, live dashboards, games |
| Caching | Yes | No | – |
| API keys and usage plans | Yes | No | – |
| AWS WAF | Yes | No | – |
| Private endpoint (only from VPCs) | Yes | No | – |
| Request validation, transformations | Yes | Limited | – |
| Authorizers | IAM, Cognito, Lambda, JWT (since November 2026) | IAM, JWT (Cognito included), Lambda | IAM, Lambda |
| Price | Higher | Lower | Per message and connection minute |

**Trap:** "the API must be protected by AWS WAF", "must cache responses", or "must give each customer an API key with a quota" all need a **REST API**. Older material says JWT authorizers are for HTTP APIs only; REST APIs gained them in November 2026.

## Endpoint types (REST)

| Type | Clients | Notes |
|---|---|---|
| **Edge-optimized** | Spread around the world | Requests enter through CloudFront's network; the default for REST APIs |
| **Regional** | In the same Region, or behind your own CloudFront distribution | Most control; HTTP APIs are always Regional |
| **Private** | Only from VPCs, through an interface VPC endpoint | For internal APIs; a resource policy says which VPCs or endpoints may call |

## Limits worth knowing

- **Integration timeout**: up to **29 seconds** by default. Regional and private REST APIs can ask for longer since June 2024 (edge-optimized can't); older material says 29 seconds is a hard limit. HTTP APIs allow up to 30 seconds.
- **Payload**: 10 MB per request.
- For longer work, return at once and finish asynchronously: put the request on a queue or start a Step Functions execution, and let the client poll or get a callback.

## Throttling and usage plans

- By default an account can send **10,000 requests per second** across its APIs in a Region, with bursts of 5,000 (a soft limit). Requests above the limit get `429 Too Many Requests`.
- **Stage** and **method** throttles set lower limits for one API or route.
- A **usage plan** gives each client an **API key** with its own rate, burst and quota (requests per day, week or month). API keys identify clients for metering; they aren't a way to authenticate users.

**Trap:** API Gateway can accept 10,000 requests per second while Lambda's default concurrency is 1,000. Throttle the API, or raise Lambda's quota, so the backend isn't the one that fails.

## Caching (REST)

A stage cache keeps responses for a **TTL** of 300 seconds by default (0 to 3,600), in a size you choose from 0.5 GB to 237 GB, billed by the hour. It cuts latency and the number of calls to the backend for repeated reads. Cache keys can include headers and query strings; clients can be allowed to bypass the cache.

## Authorizing callers

| Authorizer | How | Use for |
|---|---|---|
| **IAM** | Callers sign requests with AWS credentials (SigV4) | Other AWS services, internal apps with roles, users with Cognito identity pool credentials |
| **Cognito user pool** | Callers send the token from a user pool sign-in | Your own app's users, with no code to check tokens |
| **JWT** | Tokens from any OpenID Connect or OAuth 2.0 provider | Users of another identity provider |
| **Lambda authorizer** | Your function checks the request (a token, headers) and returns a policy, which can be cached | Custom schemes, third-party tokens |

Add **resource policies** (REST) to allow or deny by account, IP range or VPC endpoint, and **mutual TLS** on a custom domain for client certificates.

## Integrations

- **Lambda proxy**: the whole request goes to the function, which returns the response. The usual serverless API.
- **HTTP**: to any HTTP endpoint, such as an ALB.
- **Private integrations** to resources in a VPC through a **VPC link** (to an NLB or ALB, or Cloud Map for HTTP APIs).
- **AWS service integrations**: send a request straight to SQS, Step Functions, DynamoDB or Kinesis, with no function in between. **Trap:** "accept requests and put them on a queue with the LEAST code" is a direct API Gateway to SQS integration, not a function that only forwards.

```tryit
{
  "title": "An HTTP API in front of a function: its permission and its throttle",
  "href": "/apigateway",
  "steps": [
    "Start from the function `course-hello` of the Lambda lesson's Try it (its first two steps are enough). Open **API Gateway**, choose **Create HTTP API**, name it `course-api` and press **Create API**. Its page opens, with a `$default` stage that deploys every change at once.",
    "Under **Integrations**, choose **Create integration**: function `course-hello`, and create it. Under **Routes**, choose **Create route**: method `GET`, path `/hello`, the `course-hello` integration. **Functions it calls** says that `course-hello` doesn't let API Gateway call it: calls get 500.",
    "Under **Send a request**, choose **GET /hello** after **Fill from** and press **Send request**. The answer is **500 Internal Server Error**, and the checks say why: the function has no permission that lets `apigateway.amazonaws.com` call it.",
    "Under **Functions it calls**, choose **Allow API Gateway to call it**, then send the request again: **200** with `{\"hello\": \"world\"}`. The function's resource policy now lets this API call it: the permission that `aws lambda add-permission`, or Terraform's `aws_lambda_permission`, gives.",
    {
      "text": "Under **Stages**, choose **Edit** for `$default`: turn on **Throttle every route**, rate `1`, burst `1`, and save. Copy the API's **URL on the emulator** from **Details**, then call it five times in a row:",
      "code": "URL=<the URL on the emulator>\nfor i in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' --cacert \"$AWS_CA_BUNDLE\" $URL/hello; done"
    },
    "It prints `200 429 429 429 429`: the first call used the burst, and the others came faster than one a second. A second later it answers 200 again.",
    "Edit `$default` again and choose **Add a limit for GET /hello**: rate `0`, burst `0`, and save. Send the request from the page: **429 Too Many Requests**, and the Throttling check says that the limit is the route's own setting, which replaces the stage's.",
    "Delete the API with **Delete** at the top of its page."
  ],
  "note": "On AWS, an account can send 10,000 requests a second with a burst of 5,000 across its APIs in a Region; stage and route limits only lower that. The emulator serves the API on its main port, under /_aws/execute-api/: that URL stands for https://<api-id>.execute-api.<region>.amazonaws.com."
}
```

```tryit
{
  "title": "A REST API that needs an API key, with a quota",
  "href": "/apigateway",
  "steps": [
    {
      "text": "Make a REST API whose `GET /orders` needs an API key, with a mock integration (API Gateway answers by itself), and deploy it to the stage `dev`. The console doesn't edit a REST API's resources, so use the CLI:",
      "code": "RID=$(aws apigateway create-rest-api --name course-rest --query id --output text)\nROOT=$(aws apigateway get-resources --rest-api-id $RID --query 'items[0].id' --output text)\nOID=$(aws apigateway create-resource --rest-api-id $RID --parent-id $ROOT --path-part orders --query id --output text)\naws apigateway put-method --rest-api-id $RID --resource-id $OID --http-method GET \\\n  --authorization-type NONE --api-key-required > /dev/null\naws apigateway put-integration --rest-api-id $RID --resource-id $OID --http-method GET --type MOCK \\\n  --request-templates '{\"application/json\":\"{\\\"statusCode\\\": 200}\"}' > /dev/null\naws apigateway put-method-response --rest-api-id $RID --resource-id $OID --http-method GET --status-code 200 > /dev/null\naws apigateway put-integration-response --rest-api-id $RID --resource-id $OID --http-method GET --status-code 200 \\\n  --response-templates '{\"application/json\":\"{\\\"orders\\\": []}\"}' > /dev/null\naws apigateway create-deployment --rest-api-id $RID --stage-name dev > /dev/null"
    },
    "Open **API Gateway**, then `course-rest`. **Resources and methods** shows `GET /orders`: mock, API key **Required**. Under **Send a request**, choose **GET /orders** and press **Send request**: **403 Forbidden**, because the request has no `x-api-key` header.",
    "Open **API keys** in the navigation, choose **Create API key**, name it `course-key` and create it. It's in no usage plan, so it's refused everywhere. Choose **Show** and copy its value.",
    "Open **Usage plans** and choose **Create usage plan**: name `course-plan`; keep the throttle of 10 requests a second, burst 5; turn on **Quota**, `3` a day; under **REST API** choose `course-rest`, then **Add stage** for `dev`; tick `course-key`; and create it.",
    "Back on `course-rest`'s page, put `x-api-key: <the key's value>` in the request's headers and send it: **200** with `{\"orders\": []}`. The checks name the key and its plan, and count its calls against the quota.",
    "Send it three more times: 200, 200, then **429**, because the key has made its 3 calls today. A wrong value gives 403.",
    "Under **Usage plans**, choose **Usage** for `course-plan`: `course-key` made 3 calls today. The refused call isn't counted.",
    {
      "text": "Delete the plan, then the key, on their pages, then the API:",
      "code": "aws apigateway delete-rest-api --rest-api-id $RID"
    }
  ],
  "note": "API keys identify and meter clients; they don't authenticate users, so pair them with an authorizer. On AWS a usage plan's throttle and quota are applied on a best-effort basis, and a few calls past them can get through. In the emulator, a stage's method throttle of 0 doesn't refuse calls: use 1 to see it work."
}
```

## A serverless web application

Static files (HTML, JavaScript) in S3 behind CloudFront; the API on API Gateway with a Cognito authorizer; Lambda functions for the logic; DynamoDB for data. Every layer scales by itself, and nothing costs anything at zero traffic except storage. Unit 16 builds it end to end.
