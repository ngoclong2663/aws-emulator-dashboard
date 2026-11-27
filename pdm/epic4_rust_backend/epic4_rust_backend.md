# Epic 4: Rust Backend

| | |
|---|---|
| **Status** | Built (M1): full `/api/v1` parity for health, S3, DynamoDB and IAM; Next.js Route Handlers kept as a fallback |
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

## Built (M1)
- `backend/` workspace: `api` (binary), `shared`, `s3`, `dynamodb`, `iam`. Each service crate has domain → ports → application (one use case per file) → adapters → http, as in rust-skills.
- **Parity:** a 49-request scenario gives the same status, error code and JSON shape as the Next.js handlers (including validation `details`).
- **Streaming:** uploads go straight from the multipart request to S3 in 8 MiB parts, and downloads stream back.
- **Cross-cutting:**
  - request IDs, tracing, CORS for the console origin;
  - rate limiting (100 requests/s, bursts of 300) and a 120 s timeout;
  - graceful shutdown.
- **Checks:** 12 unit tests on the pure rules (bucket names, previews, key conditions, DynamoDB JSON round trip, policy decoding), plus `cargo fmt --check` and `clippy -D warnings`. All run with `make backend-test` and `make backend-check`.
- **Run:**
  - `make web-rust` runs the emulator, the Rust API and the console pointed at it.
  - `make web` keeps the Next.js API.

## Decisions
| Decision | Why |
|---|---|
| Cargo runs in Docker (`backend/Dockerfile.dev`, named volumes for the registry and build cache) | No Rust toolchain needed on the Mac |
| The API container shares the emulator container's network | It reaches the emulator at 127.0.0.1, where the self-signed certificate is valid. The emulator container publishes port 8080 for it |
| The SDK HTTP client trusts only the emulator's `ca.pem` | Clients are rebuilt when the emulator restarts with a new certificate and new keys |
| No embedded-emulator tests yet | `aws-emulator-embedded` pulls in the emulator's whole router (about 400 services), too heavy to compile for now. The rules are unit tested, and parity is tested against the running emulator |
| Next.js Route Handlers stay for now | `make web` still works without the Rust API. Remove them (step 4 of the approach) once the Rust API is the daily driver |

## Next
- ~~Move the parity scenario into the repository~~: done, `scripts/api-parity.py` (`make parity`). Next: run it in CI.
- Integration tests with `aws-emulator-embedded` (or a shared test emulator container).
- Then remove `web/src/app/api` and `web/src/server`.
