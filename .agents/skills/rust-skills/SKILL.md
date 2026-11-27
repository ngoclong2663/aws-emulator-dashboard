---
name: rust-skills
description: Guide for building Rust backend services in this project with Axum 0.8 and Tokio. Covers Cargo workspace layout, clean layered modules (domain, use cases, ports, adapters, http), dependency injection through an AppState of Arc<dyn Trait> ports, ValidatedJson/ValidatedQuery extractors with the validator crate, tower-http and tower_governor middleware, a central AppError (thiserror + IntoResponse) using the project's { error: { code, message, details } } contract, tracing logs, the AWS SDK for Rust pointed at AWS Emulator (credentials and CA reload, path-style S3), embedded-emulator integration tests, and optional sqlx with migrations and transactions.
---

# Rust / Axum Backend Skill Guide

Use this skill when you create, extend, refactor or review a Rust backend in this project, for example the `/api/v1` service planned in [pdm/epic4_rust_backend](../../../pdm/epic4_rust_backend/epic4_rust_backend.md).

---

## Stack

| Concern | Crate (version checked 2026-11) |
|---|---|
| HTTP framework | `axum` 0.8, `axum-extra` 0.12 |
| Runtime | `tokio` 1 (`full` in binaries, `macros` + `rt-multi-thread` in tests) |
| Middleware | `tower` 0.5, `tower-http` 0.7 (trace, cors, timeout, request-id, limit), `tower_governor` 0.8 (rate limit) |
| Serialization | `serde` 1, `serde_json` 1 |
| Validation | `validator` 0.21 (`derive` feature) |
| Errors | `thiserror` 2 for typed errors in library code, `anyhow` 1 only in `main.rs` and tests |
| Logging | `tracing` 0.1, `tracing-subscriber` 0.3 (`env-filter`, `json`) |
| Config | `figment` 0.10 (env + `.env` through `dotenvy`) |
| AWS | `aws-config` 1, `aws-sdk-s3` / `aws-sdk-dynamodb` / `aws-sdk-iam` / `aws-sdk-sts` 1 |
| OpenAPI | `utoipa` 6, `utoipa-swagger-ui` 10 |
| Database (only if needed) | `sqlx` 0.9 (`postgres`, `runtime-tokio`, `tls-rustls`, `migrate`) |
| Emulator in tests | `aws-emulator-embedded` (git dependency, pinned to a release commit) |

Check the latest versions with `cargo search <crate>` before adding a dependency. Use `cargo add`, never edit versions by hand without checking.

---

## Reference guides

| Topic / task | Reference | Focus |
|---|---|---|
| **Architecture & structure** | [references/architecture-and-structure.md](references/architecture-and-structure.md) | Workspace layout, module layers, dependency direction, mappers |
| **State & dependency injection** | [references/state-and-dependency-injection.md](references/state-and-dependency-injection.md) | `AppState`, `Arc<dyn Port>`, `FromRef`, wiring in `bootstrap.rs` |
| **Routing & middleware** | [references/routing-and-middlewares.md](references/routing-and-middlewares.md) | Routers per module, `ValidatedJson<T>`, tower-http stack, rate limiting |
| **Errors & DTOs** | [references/error-handling-and-dtos.md](references/error-handling-and-dtos.md) | `AppError`, `IntoResponse`, error JSON contract, DTO rules |
| **AWS SDK & AWS Emulator** | [references/aws-sdk-and-emulator.md](references/aws-sdk-and-emulator.md) | Client setup for the emulator, credentials/CA reload, S3 path style, error mapping |
| **Testing** | [references/testing.md](references/testing.md) | Unit tests for rules, embedded emulator tests, router tests with `oneshot` |
| **Database & migrations (optional)** | [references/database-and-migrations.md](references/database-and-migrations.md) | sqlx pool, migrations, transactions passed explicitly |

---

## Core rules

1. **Layered modules.** Each feature (an AWS service such as `s3`, or a product feature) is a module with `domain/`, `application/`, `ports/`, `adapters/` and `http/`. Dependencies point inward: `http → application → domain`, and `adapters` implement `ports`. `domain` never imports axum, the AWS SDK or sqlx.
2. **One use case per file.** Each file in `application/` holds one `async fn` method on the module's `<Module>UseCases` struct (`list_buckets.rs`, `create_bucket.rs`). Business rules go in use cases or in pure functions in `domain/rules.rs`. No separate "service" layer.
3. **Ports are traits, adapters implement them.** `ports/out.rs` defines what the module needs (`trait ObjectStore`). `adapters/aws_s3.rs` implements it with the AWS SDK. Use cases only see `Arc<dyn ObjectStore>`, so tests can swap in an embedded emulator or a fake.
4. **Explicit dependency injection.** Build every adapter and use case once in `bootstrap.rs` and put them in `AppState`. Handlers receive what they need through `State<...>` (with `FromRef` sub-states). No global singletons, no `lazy_static` clients.
5. **Validate at the edge.** Request DTOs derive `Deserialize + Validate`. Handlers take `ValidatedJson<T>` / `ValidatedQuery<T>`, so an invalid body never reaches a use case.
6. **One error type per module, one response format.** Module errors (`S3Error`) are `thiserror` enums and convert into `AppError`. `AppError` implements `IntoResponse` and writes `{ "error": { "code", "message", "details" } }`. Never `unwrap()` or `expect()` in request paths. Never leak AWS error internals: map them.
7. **Structured logging with `tracing`.** `#[tracing::instrument(skip(self))]` on use cases. Log fields, not formatted strings. `TraceLayer` + request IDs on every request. Never log secrets (access keys, tokens, object bodies).
8. **Middleware on every router:** request ID, trace, timeout, body size limit, CORS (only the frontend origin), and rate limiting on mutation routes.
9. **Async hygiene.** No blocking calls on the runtime (`std::fs`, `std::thread::sleep`). Use `tokio::fs` or `spawn_blocking`. Stream large bodies (`ByteStream` → `axum::body::Body`), never collect a whole object into memory without a size cap.
10. **Graceful shutdown** through `axum::serve(...).with_graceful_shutdown(shutdown_signal())`.

---

## Project file structure

```text
backend/
├── Cargo.toml                    # [workspace] (members, shared dependency versions)
├── .env.example
├── crates/
│   ├── api/                      # Binary: config, bootstrap, router, middleware
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── main.rs           # tokio::main → config → tracing → bootstrap → serve
│   │       ├── config.rs         # AppConfig (figment)
│   │       ├── telemetry.rs      # tracing-subscriber setup
│   │       ├── bootstrap.rs      # builds adapters, use cases, AppState
│   │       ├── state.rs          # AppState + FromRef impls
│   │       ├── router.rs         # /api/v1 router: merges module routers + middleware
│   │       ├── openapi.rs        # utoipa ApiDoc
│   │       └── shutdown.rs
│   ├── shared/                   # Library: AppError, extractors, pagination, AWS client factory
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── error.rs          # AppError, ErrorBody, IntoResponse
│   │       ├── extract.rs        # ValidatedJson<T>, ValidatedQuery<T>
│   │       ├── pagination.rs     # Page<T> { items, next_token }
│   │       └── aws/
│   │           ├── mod.rs
│   │           ├── emulator.rs   # EmulatorSettings, credentials + CA loading
│   │           └── clients.rs    # AwsClients (reloadable)
│   └── s3/                       # Library: one crate per feature module
│       ├── Cargo.toml
│       ├── src/
│       │   ├── lib.rs            # pub fn router() + pub use of public types
│       │   ├── domain/
│       │   │   ├── mod.rs
│       │   │   ├── bucket.rs     # Bucket, BucketName (newtype with validation)
│       │   │   ├── object.rs     # ObjectSummary, Folder, ObjectKey
│       │   │   └── rules.rs      # pure rules (bucket naming, size limits), unit tested
│       │   ├── ports/
│       │   │   ├── mod.rs
│       │   │   └── out.rs        # trait ObjectStore
│       │   ├── application/
│       │   │   ├── mod.rs        # S3UseCases struct + constructor
│       │   │   ├── list_buckets.rs
│       │   │   ├── create_bucket.rs
│       │   │   └── delete_bucket.rs
│       │   ├── adapters/
│       │   │   ├── mod.rs
│       │   │   └── aws_s3.rs     # impl ObjectStore with aws_sdk_s3::Client
│       │   ├── http/
│       │   │   ├── mod.rs        # router(): Router<S3State>
│       │   │   ├── dto.rs        # request/response DTOs (+ mappers From<Domain>)
│       │   │   └── handlers.rs
│       │   └── error.rs          # S3Error (thiserror) + From<S3Error> for AppError
│       └── tests/
│           └── s3_embedded.rs    # integration tests against an embedded emulator
└── migrations/                   # only if a database is added
```

A small service can start as one crate with the same `src/modules/<module>/...` folders, and split into crates later. Keep the folder names the same either way.

---

## Adding a feature module (example: `dynamodb`)

1. **Domain**: `domain/table.rs`, `domain/item.rs`, `domain/rules.rs` with plain structs and pure functions. Unit tests sit next to the rules.
2. **Port**: `ports/out.rs` with a `#[async_trait] pub trait TableStore: Send + Sync` (the `async-trait` crate keeps the trait usable as `Arc<dyn TableStore>`; native `async fn` in traits is not object-safe).
3. **Adapter**: `adapters/aws_dynamodb.rs` implements the port with `aws_sdk_dynamodb::Client` and maps SDK errors into `DynamoDbError`.
4. **Use cases**: `application/mod.rs` defines `DynamoDbUseCases { store: Arc<dyn TableStore> }`, then one file per use case (`scan_items.rs`, `put_item.rs`).
5. **HTTP**: `http/dto.rs` (validated request DTOs, response DTOs, `From<Domain>` mappers), `http/handlers.rs`, `http/mod.rs` with `pub fn router() -> Router<DynamoDbState>`.
6. **Errors**: `error.rs` with `DynamoDbError` and `impl From<DynamoDbError> for AppError`.
7. **Wire up**: build the adapter and use cases in `api/src/bootstrap.rs`, add the sub-state to `AppState` with a `FromRef` impl, and `.nest("/dynamodb", dynamodb::router())` in `api/src/router.rs`.
8. **Tests**: `tests/dynamodb_embedded.rs` runs the use cases against `AwsEmulatorEmbedded`.
9. **OpenAPI**: annotate handlers with `#[utoipa::path(...)]` and register them in `openapi.rs`.

---

## Review checklist

- [ ] `domain/` has no axum, AWS SDK or sqlx imports
- [ ] One use case per file, all on `<Module>UseCases`
- [ ] Use cases depend on `Arc<dyn Port>`, not on concrete SDK clients
- [ ] All state built in `bootstrap.rs`; handlers use `State<...>`
- [ ] Request DTOs derive `Validate` and handlers use `ValidatedJson` / `ValidatedQuery`
- [ ] Errors flow through `AppError` and the JSON is `{ error: { code, message, details } }`
- [ ] No `unwrap()` / `expect()` / `panic!` in request paths
- [ ] AWS errors mapped to typed errors (not-found → 404, conflict → 409, ...)
- [ ] S3 client uses `force_path_style(true)` and the `127.0.0.1` endpoint
- [ ] Large bodies are streamed, with size limits
- [ ] `TraceLayer`, request ID, timeout, body limit, CORS and rate limiting attached
- [ ] `#[tracing::instrument]` on use cases, no secrets in logs
- [ ] Integration tests run against an embedded emulator
- [ ] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` pass
