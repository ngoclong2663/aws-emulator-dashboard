# Emulator Console API (Rust)

The `/api/v1` contract of the console in Rust (Axum 0.8), following [rust-skills](../.agents/skills/rust-skills/SKILL.md). It returns the same routes, JSON and error codes as the Next.js Route Handlers, so the frontend switches with one environment variable.

## Run it

From the repository root. The local targets use the host's Rust ([rustup](https://rustup.rs)). Compiling in Docker (`make backend`, `make web-rust`) needs 12 GB of Docker memory: `aws-sdk-ec2` needs 4 GB natively and is killed in an 8 GB VM.

```bash
make web-rust        # emulator + Rust API on :8080 + console on :3000 calling the Rust API
make backend         # only the Rust API (rebuilds, then restarts it)
make be              # run it on this machine, on :8081 (the emulator container holds :8080)
make fe              # the console on :3000, using make be
make backend-logs    # follow the container's logs
make backend-test    # unit tests
make backend-check   # cargo fmt --check + clippy -D warnings
```

The API container joins the emulator container's network, so it reaches the emulator at `127.0.0.1:9297`, where the emulator's certificate is valid. That's why `infra/aws-emulator/run.sh` also publishes port 8080. If your emulator started before that change, run `make emulator-restart` once (its in-memory data is lost).

## Layout

```text
backend/
├── Cargo.toml            # workspace and shared dependency versions
├── Dockerfile.dev        # rust:1-slim + cmake/clang (aws-lc for TLS)
└── crates/
    ├── api/              # binary: config, bootstrap (composition root), router, health
    ├── shared/           # AppError contract, ValidatedJson/Query, emulator clients, SDK error mapping
    ├── s3/               # domain · ports · application (one use case per file) · adapters · http
    ├── dynamodb/         # same layers; AttrValue serializes exactly as DynamoDB JSON
    ├── iam/              # same layers; cleanup rules (delete user/role/policy) in the use cases
    └── sqs/              # same layers; queues by name, DLQ redrive via message move tasks
```

## How it connects to the emulator

- `shared::aws::AwsClients` reads `~/.aws/emulator/<port>/emulator_credentials` and `ca.pem`. It rebuilds the SDK clients when those files change, because the emulator writes new ones on every start.
- The HTTP client trusts **only** the emulator's certificate (no system roots), and never falls back to the default AWS credential chain.
- S3 uses path style; IAM is signed for `us-east-1`; retries are off and connections time out after 2 s.

## Configuration

| Variable | Default | |
|---|---|---|
| `BACKEND_BIND` / `BACKEND_PORT` | `127.0.0.1` / `8080` | `make backend` binds `0.0.0.0` inside the container |
| `CORS_ORIGIN` | `http://localhost:3000` | The console's origin |
| `EMULATOR_HOST` / `EMULATOR_PORT` / `EMULATOR_REGION` | `127.0.0.1` / `9297` / `us-east-1` | Same as the Next.js console |
| `EMULATOR_FILES_DIR` | `$HOME/.aws/emulator/<port>` | |
| `S3_MAX_UPLOAD_MB` | `64` | Files over 8 MiB are streamed as multipart |
| `RUST_LOG` | info for this service | `tracing` filter |

## Parity with the Next.js API

`make parity` runs `scripts/api-parity.py`: 75 requests over S3, DynamoDB, IAM and SQS, errors included. Both APIs give the same status, error code and JSON shape for every step. Uploads stream: a 20 MiB file goes up as three parts and downloads byte for byte.
