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

## A serverless web application

Static files (HTML, JavaScript) in S3 behind CloudFront; the API on API Gateway with a Cognito authorizer; Lambda functions for the logic; DynamoDB for data. Every layer scales by itself, and nothing costs anything at zero traffic except storage. Unit 16 builds it end to end.
