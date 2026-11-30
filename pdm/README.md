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

## Terraform
Terraform (AWS provider **5.x**) applies cleanly to the emulator and the console shows the result: see [docs/aws-emulator/terraform.md](../docs/aws-emulator/terraform.md) and `make tf-apply`. Provider 6.x hangs on S3 buckets (S3 Control).

## Candidates (measured on emulator 1.0.635, not planned yet)

| Service | Finding |
|---|---|
| **RDS** | `CreateDBInstance` (postgres) is `available` in about 2 s with a **real endpoint** (`0.0.0.0:<port>` inside the emulator). It speaks the PostgreSQL wire protocol (psql connects, reports 18.3, checks passwords) but the SQL engine behind it is small: `default now()`, identity columns, `create schema`, functions and `\d` fail, so real migrations and ORMs do too. Instances, snapshots and clusters work as records. **Use a real PostgreSQL container for SQL**; a control-plane viewer could come later. To reach it from the host, start the emulator with `EMULATOR_LISTENER_PORT_RANGE` published |
| **ELBv2** (suggested next) | 90% fidelity. Load balancers, listeners, rules and target groups work, and an ALB listener is **real**: fixed responses, redirects and rules answer on `127.0.0.1:<port>` inside the emulator. **Forwarding never reaches a target**: health is always `unhealthy` and the client gets 502 (503 for an empty group). From the Mac, the port needs `EMULATOR_LISTENER_PORT_RANGE` published (an emulator restart). Its network interfaces keep a VPC from being deleted |
| ECS / EKS | Control plane only: ECS containers never run; EKS has no Kubernetes API server |

## Architecture decisions

1. **One Next.js app first.** Next.js Route Handlers act as a thin pass-through between the browser and the emulator. The browser can't call the emulator directly for three reasons:
   - every request must be signed with SigV4 using keys that must stay on the server;
   - the emulator uses a self-signed HTTPS certificate;
   - the emulator doesn't send CORS headers.
2. **Build it ready for a separate backend.** The frontend only calls `/api/v1/...` through `src/lib/api-client.ts`, and the base URL comes from `NEXT_PUBLIC_API_BASE_URL`. AWS SDK calls live in `src/server/` behind `server-only`. Epic 4 can replace the API layer without changing the UI.
3. **Only list services that work in the emulator, and say what isn't real.** EC2 (Epic 8) and VPC (Epic 7) are configuration only: no instance boots and no traffic flows, so their pages say so. IAM policies are evaluated for users' own keys, but not exactly like AWS and not for every operation, so the IAM pages say so.
4. **No AWS branding.** The layout is familiar (service sidebar, resource tables, detail panels), but the product has its own name, colors and logo.

## Folder convention

```
pdm/epic<N>_<name>/epic<N>_<name>.md
```

Background notes on each emulator service are in [docs/aws-emulator/](../docs/aws-emulator/).
