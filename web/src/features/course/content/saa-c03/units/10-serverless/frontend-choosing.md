Three more services from the exam guide's list help teams build and ship applications rather than run them. Then the unit in one table.

## AWS Amplify

**Amplify** is for front-end and full-stack web and mobile developers who want to ship without assembling AWS services by hand.

- **Hosting**: connect a Git repository, and every push builds and deploys the site (static sites and server-side rendered apps such as Next.js) to a global CDN, with custom domains, HTTPS, and a preview environment per branch.
- **Backend**: authentication, a data API and storage, defined in code and created in your account (Cognito, AppSync, DynamoDB and S3 behind the scenes in Amplify Gen 2).
- In November 2026 AWS relaunched Amplify as one service with hosting, a managed PostgreSQL database, sign-in and a generated data API under a single monthly plan. Existing apps keep working unchanged.

**Trap:** "a front-end team wants Git-based deployments of a React or Next.js web app, with branch previews and the least infrastructure work" is Amplify Hosting. Building the same with S3, CloudFront and a pipeline works, but with more to set up.

## AWS Device Farm

**Device Farm** tests Android, iOS and web apps on **real, physical phones and tablets** hosted by AWS, and web apps in desktop browsers.

- **Automated tests**: upload the app and tests (Appium, Espresso, XCTest and more), and run them on many devices in parallel, with logs, screenshots and videos.
- **Remote access**: use a real device from your browser to reproduce a bug.
- It runs in one Region, US West (Oregon), and test hosts can reach private endpoints in your VPC.

**Trap:** "test the mobile app on many real device models before each release, without buying devices" is Device Farm. An emulator in a CI pipeline doesn't use real hardware.

## AWS Serverless Application Repository

The **Serverless Application Repository** (SAR) is a catalogue of serverless applications packaged as **AWS SAM** templates. Teams publish an application (functions, APIs, tables) once, privately to chosen accounts or publicly, and others deploy it into their own accounts in a few clicks, with parameters.

Choose it to share reusable serverless components across teams or accounts, such as a standard log processor or an image-resizing function, without copying code.

**AWS SAM** (Serverless Application Model) itself is an extension of CloudFormation for serverless resources, with a CLI that builds, tests locally and deploys. CloudFormation is unit 13.

## Choosing

| Requirement | Choose |
|---|---|
| Run code on events, no servers, pay only when it runs | Lambda |
| A function must reach a private database | Lambda attached to the VPC (NAT gateway for internet, VPC endpoints for AWS services) |
| No cold starts for a latency-sensitive API | Provisioned concurrency (or SnapStart for Java, Python, .NET) |
| Stop one function using up the account's concurrency, or cap it | Reserved concurrency |
| Many functions overwhelm a relational database's connections | RDS Proxy |
| A managed API with keys, quotas, caching or WAF | API Gateway REST API |
| A cheap, simple proxy to Lambda with JWT auth | API Gateway HTTP API |
| Two-way real-time messages with clients | API Gateway WebSocket API |
| An API only reachable from VPCs | Private REST API with an interface endpoint |
| One HTTPS address for one function, no API features | Lambda function URL |
| Requests straight onto a queue, no code | API Gateway service integration with SQS |
| Coordinate steps with retries, branches, waits, human approval | Step Functions Standard |
| High-volume, short workflows (under 5 minutes) | Step Functions Express |
| Sign up and sign in app users, social or SAML login | Cognito user pool |
| App users need temporary AWS credentials, or guest access | Cognito identity pool |
| Run containers with the least operational overhead | ECS on Fargate |
| Kubernetes, managed control plane | EKS (with Fargate or Auto Mode for less node work) |
| Containers need GPUs, or steady load on discounted instances | ECS or EKS on EC2 |
| Store, scan and replicate container images | ECR |
| Your own servers as ECS capacity | ECS Anywhere |
| Kubernetes on premises, disconnected from AWS | EKS Anywhere |
| The EKS Kubernetes build, run and supported by yourself | EKS Distro |
| Git-based hosting for a web front end, with branch previews | Amplify |
| Test on real mobile devices | Device Farm |
| Share and deploy packaged serverless apps across accounts | Serverless Application Repository |

Next: the unit's quiz, then this unit's lab, *An API that costs nothing when idle*.
