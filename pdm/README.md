# Product docs (pdm)

Product plan for **Emulator Console**, a local web dashboard for browsing and managing resources in [AWS Emulator](https://github.com/aws/aws-emulator).

AWS Emulator is the official AWS tool that answers AWS API calls on your own machine. It has no graphical interface. Emulator Console adds one.

## Epics

| # | Epic | Status | Summary |
|---|---|---|---|
| 1 | [S3 Explorer](epic1_s3_explorer/epic1_s3_explorer.md) | M1–M3 built | App foundation (shell, emulator connection, API layer) and a full S3 bucket and object browser |
| 2 | [DynamoDB Explorer](epic2_dynamodb_explorer/epic2_dynamodb_explorer.md) | In progress | Tables, items, query and scan |
| 3 | [IAM Viewer](epic3_iam_viewer/epic3_iam_viewer.md) | In progress | Users, roles, policies and access keys, with how the emulator evaluates policies |
| 4 | [Rust Backend](epic4_rust_backend/epic4_rust_backend.md) | M1 built | The `/api/v1` contract in Rust (Axum), at full parity with the Next.js handlers |
| 5 | [SQS Explorer](epic5_sqs_explorer/epic5_sqs_explorer.md) | M1–M3 built | Queues with live counts, send and poll messages, dead-letter redrive |

## Architecture decisions

1. **One Next.js app first.** Next.js Route Handlers act as a thin pass-through between the browser and the emulator. The browser can't call the emulator directly for three reasons:
   - every request must be signed with SigV4 using keys that must stay on the server;
   - the emulator uses a self-signed HTTPS certificate;
   - the emulator doesn't send CORS headers.
2. **Build it ready for a separate backend.** The frontend only calls `/api/v1/...` through `src/lib/api-client.ts`, and the base URL comes from `NEXT_PUBLIC_API_BASE_URL`. AWS SDK calls live in `src/server/` behind `server-only`. Epic 4 can replace the API layer without changing the UI.
3. **Only list services that work in the emulator.** EC2 is out of scope because the emulator runs no instances. IAM policies are evaluated for users' own keys, but not exactly like AWS, so the IAM pages say so.
4. **No AWS branding.** The layout is familiar (service sidebar, resource tables, detail panels), but the product has its own name, colors and logo.

## Folder convention

```
pdm/epic<N>_<name>/epic<N>_<name>.md
```

Background notes on each emulator service are in [docs/aws-emulator/](../docs/aws-emulator/).
