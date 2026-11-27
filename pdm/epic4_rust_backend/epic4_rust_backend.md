# Epic 4: Rust Backend

| | |
|---|---|
| **Status** | Future. Start only when one of the triggers below happens |
| **Goal** | Move the `/api/v1` layer out of Next.js Route Handlers into a separate Rust service, without changing the frontend |
| **Guide** | [rust-skills](../../.agents/skills/rust-skills/SKILL.md) |

## Why Rust
- AWS Emulator itself is written in Rust, and it has an **embedded mode** (the `aws-emulator-embedded` crate). Backend tests can run a separate in-process emulator for each test, with no Docker, ports or certificates.
- The AWS SDK for Rust can stream large S3 objects with low memory use.
- One fast binary is simple to ship next to the emulator.

## Triggers (any one)
1. Route Handlers start to hold real logic (several steps per request, retries, data reshaping across services).
2. Large uploads, downloads or streaming responses become common.
3. The dashboard becomes a shared team service with logins, roles or its own database (saved queries, history).
4. The dashboard has to manage emulators: start and stop them, run one per Region, run background polling.

## Approach
1. Write `/api/v1` down as an OpenAPI document, taken from the Next.js Route Handlers.
2. Build the Rust service (Axum) following the rust-skills layout: one module per AWS service (`s3`, `dynamodb`, `iam`) with domain, use cases and adapters.
3. Test each module against embedded emulators.
4. Point `NEXT_PUBLIC_API_BASE_URL` at the Rust service, then remove the Next.js Route Handlers and `src/server/`.

## Done when
- Every `/api/v1` endpoint answers with the same JSON shapes and error format as before.
- The frontend works without code changes.
- Route Handlers in Next.js are removed.
