# Product docs (pdm)

Product plan for **Emulator Console**, a local web dashboard for browsing and managing resources in [AWS Emulator](https://github.com/aws/aws-emulator).

AWS Emulator is the official AWS tool that answers AWS API calls on your own machine. It has no graphical interface. Emulator Console adds one.

## Epics

| # | Epic | Status | Summary |
|---|---|---|---|
| 1 | [S3 Explorer](epic1_s3_explorer/epic1_s3_explorer.md) | M1–M3 built | App foundation (shell, emulator connection, API layer) and a full S3 bucket and object browser |
| 2 | [DynamoDB Explorer](epic2_dynamodb_explorer/epic2_dynamodb_explorer.md) | M1–M2 built | Tables, items, query and scan, indexes, TTL and streams, PartiQL |
| 3 | [IAM Viewer](epic3_iam_viewer/epic3_iam_viewer.md) | M1–M2 built | Users, groups, roles, policies (inline, versions) and access keys; access check; how the emulator evaluates policies |
| 4 | [Rust Backend](epic4_rust_backend/epic4_rust_backend.md) | M1 built | The `/api/v1` contract in Rust (Axum), at full parity with the Next.js handlers |
| 5 | [SQS Explorer](epic5_sqs_explorer/epic5_sqs_explorer.md) | M1–M3 built | Queues with live counts, send and poll messages, dead-letter redrive |
| 6 | [Parameter Store and Secrets Manager](epic6_parameter_store/epic6_parameter_store.md) | M1–M4 built | App configuration by path (SecureString, versions, labels, export as .env) and secrets (versions, stages, recovery and restore) |
| 7 | [VPC Viewer](epic7_vpc_viewer/epic7_vpc_viewer.md) | M1–M3 built | See the network your IaC created: topology, subnet types, routes, security rules |
| 8 | [EC2 Instances](epic8_ec2_instances/epic8_ec2_instances.md) | M1–M3 built | Instances, launch, key pairs, launch templates; shown inside the VPC topology (no VM runs) |
| 9 | [Load Balancers](epic9_elb/epic9_elb.md) | M1–M3 built | Load balancers, listeners, rules, target groups and targets; shown in the VPC topology (rules answer, nothing is forwarded) |
| 10 | [RDS](epic10_rds/epic10_rds.md) | Finished (M0–M2) | Databases and snapshots: see, create, change, restore, delete. M0: deleting a VPC can't pull the network from under a database |
| 11 | [ElastiCache](epic11_elasticache/epic11_elasticache.md) | M0–M1 built | Caches with their endpoints and network, and why a connection is refused. M0: deleting a VPC can't pull the network from under a serverless cache |
| 12 | [Console Home](epic12_console_home/epic12_console_home.md) | M1–M2 built | Home page, pinned services, search, one side navigation per service, and the AWS console's 2026 look |
| 13 | [EventBridge](epic13_eventbridge/epic13_eventbridge.md) | M1–M2 built | Buses, rules and schedules; send an event, see which rules match, and why it didn't arrive |
| 14 | [Lambda](epic14_lambda/epic14_lambda.md) | M1–M2 built | Functions with their triggers and whether each may call them; deploy a Node.js or Python function from a zip, call it, read its log |
| 15 | [Local deployment](epic15_local_deployment/epic15_local_deployment.md) | M1–M2 built | Deploy a backend in Docker as on AWS: settings and secrets from the emulator, data in real PostgreSQL and Redis |
| 16 | [Resources by tag](epic16_resources_by_tag/epic16_resources_by_tag.md) | M1–M4 built | One Terraform for the emulator or real AWS, tagged; pick a tag in the console to see every resource it made, with a diagram and its AWS cost |
| 17 | [Architecture designer](epic17_architecture_designer/epic17_architecture_designer.md) | M1–M4 built; nine Tier B services (epic 18 M4, M5) | Pick services and link them, or start from a template or an applied stack; see the diagram and the AWS cost as you go, then download Terraform for the emulator or real AWS |
| 18 | [Architecture course (SAA-C03)](epic18_architecture_course/epic18_architecture_course.md) | M0–M5 built | Lessons, hands-on steps on the emulator, labs graded on the stack you deploy, quizzes, practice exams in the real format and a practical exam, all original content |
| 19 | [SNS, Kinesis and KMS pages](epic19_sns_kinesis_kms/epic19_sns_kinesis_kms.md) | M0–M4 built | See topics, streams and keys; publish and find out why a message didn't arrive; put and replay records; encrypt, disable, rotate or delete a key and see what it breaks; Try it steps in units 8, 9 and 12 |
| 20 | [Route 53 and CloudFront pages](epic20_route53_cloudfront/epic20_route53_cloudfront.md) | M0–M4 built | See zones, health checks and distributions; test a record and see what AWS would answer under each routing policy; request a path and see which behaviour, cache and access rule decided; Try it steps in unit 11 |
| 21 | [CloudWatch pages](epic21_cloudwatch/epic21_cloudwatch.md) | M0–M4 built | See metrics, alarms and logs; why an alarm is in its state and whether its notification arrives; search logs and run Logs Insights; Try it steps in unit 13 |
| 22 | [Auto Scaling pages](epic22_auto_scaling/epic22_auto_scaling.md) | M0–M4 built | See groups with their instances, policies, schedule, hooks and history; why a group has its capacity and what will change it; scale by hand, run a policy, replace an instance, complete a hook, refresh; Try it steps in unit 5 |
| 23 | [API Gateway pages](epic23_api_gateway/epic23_api_gateway.md) | M0–M4 built | See HTTP and REST APIs; send a request and find out what decided the answer (route, authorizer, throttle, API key, permission, function); build an HTTP API in front of a function; protect a REST API with keys and a usage plan; Try it steps in unit 10 |
| 24 | [Step Functions and Cognito pages](epic24_stepfunctions_cognito/epic24_stepfunctions_cognito.md) | M0–M4 built | See state machines and follow an execution step by step; find out why it failed or what it waits for, and answer a task token; see user pools and identity pools; sign a user in, read the tokens, get AWS credentials, and find out why either is refused; Try it steps in unit 10 |
| 25 | [CloudTrail and Config pages](epic25_cloudtrail_config/epic25_cloudtrail_config.md) | M0–M4 built | See every API call with who made it and whether it was refused; see trails and their files, and why one delivers nothing; see Config's rules, compliance and resource histories, and why a resource is non-compliant or a rule has no answer; Try it steps in unit 13 |

## Terraform
Terraform (AWS provider **5.x**) applies cleanly to the emulator and the console shows the result: see [docs/aws-emulator/terraform.md](../docs/aws-emulator/terraform.md) and `make tf-apply`. Provider 6.x hangs on S3 buckets (S3 Control).

## Candidates (measured on emulator 1.0.635, not planned yet)

| Service | Finding |
|---|---|
| [OpenSearch](../docs/aws-emulator/opensearch.md) | Domains are faithful (84%), but the search engine is an imitation with wrong answers, and Terraform waits 10 minutes per domain. Use a real container for search |
| [DocumentDB](../docs/aws-emulator/documentdb.md) | Not planned: clusters work, but data is an imitation that is often silently wrong. Use a real MongoDB container. The RDS pages already list its clusters |
| ECS / EKS | Control plane only: ECS containers never run; EKS has no Kubernetes API server |
| CloudFormation | Faithful (2026-12-08): a stack with a bucket, a queue and a table created all three for real, with outputs; a bad property rolled back with the service's own error in the stack events; change sets show the action and replacement. A candidate for a "why did my stack fail?" page |
| Athena and Glue | Faithful (2026-12-08): `CREATE EXTERNAL TABLE` over a CSV in S3, then a `SELECT … WHERE … ORDER BY` returned the right rows and bytes scanned; the table is in Glue's catalog. A candidate for unit 14's data lake lesson |
| AWS Backup | The backup role is enforced (2026-12-08): a job without `dynamodb:CreateBackup` failed with AWS's AccessDenied message. A successful backup and restore isn't measured yet. A candidate for unit 15 |

## Architecture decisions

1. **One Next.js app first.** Next.js Route Handlers act as a thin pass-through between the browser and the emulator. The browser can't call the emulator directly for three reasons:
   - every request must be signed with SigV4 using keys that must stay on the server;
   - the emulator uses a self-signed HTTPS certificate;
   - the emulator doesn't send CORS headers.
2. **Build it ready for a separate backend.** The frontend only calls `/api/v1/...` through `src/lib/api-client.ts`, and the base URL comes from `NEXT_PUBLIC_API_BASE_URL`. AWS SDK calls live in `src/server/` behind `server-only`. Epic 4 can replace the API layer without changing the UI.
3. **Only list services that work in the emulator, and say what isn't real.** EC2 (Epic 8) and VPC (Epic 7) are configuration only: no instance boots and no traffic flows, so their pages say so. IAM policies are evaluated for users' own keys, but not exactly like AWS and not for every operation, so the IAM pages say so.
4. **No AWS branding.** The layout is familiar (service navigation, resource tables, detail panels), but the product has its own name, colors and logo.

## Folder convention

```
pdm/epic<N>_<name>/epic<N>_<name>.md
```

Background notes on each emulator service are in [docs/aws-emulator/](../docs/aws-emulator/).
