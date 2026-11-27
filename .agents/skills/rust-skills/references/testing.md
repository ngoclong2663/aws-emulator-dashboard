# Testing

Three levels, from fastest to slowest.

| Level | What | Where | Runs against |
|---|---|---|---|
| Unit | Pure domain rules, mappers | `#[cfg(test)] mod tests` next to the code | Nothing |
| Integration | Use cases + adapters | `crates/<module>/tests/*.rs` | Embedded AWS Emulator (in-process) |
| HTTP | Router, extractors, error JSON | `crates/api/tests/*.rs` | Router via `tower::ServiceExt::oneshot`, embedded emulator behind it |

## Embedded emulator

Embedded mode runs a separate emulator inside each test, in the same process. No Docker, ports, certificates or environment variables are needed, and tests can run in parallel.

```toml
# crates/s3/Cargo.toml
[dev-dependencies]
# Pin to the commit of an emulator release (see github.com/aws/aws-emulator/releases).
aws-emulator-embedded = { git = "https://github.com/aws/aws-emulator", rev = "<release-commit>" }
tokio = { version = "1", features = ["macros", "rt-multi-thread"] }
```

Building the emulator from source is supported on Linux only (x86_64, aarch64). On macOS, run these tests in a Linux container or in CI.

### A test helper

```rust
// crates/s3/tests/common/mod.rs
use std::sync::Arc;

use aws_emulator_embedded::{AwsEmulatorEmbedded, EmbeddedOptions};
use s3::{adapters::AwsS3Store, S3UseCases};

pub struct TestCtx {
    pub use_cases: S3UseCases,
    // Keep the emulator alive for the whole test.
    _emulator: AwsEmulatorEmbedded,
}

pub async fn setup() -> TestCtx {
    let emulator = AwsEmulatorEmbedded::new(EmbeddedOptions::default());
    let config = aws_config::defaults(aws_config::BehaviorVersion::latest())
        .http_client(emulator.http_client())
        .region(aws_config::Region::new("us-east-1"))
        .credentials_provider(emulator.aws_credentials_provider())
        .load()
        .await;
    let client = aws_sdk_s3::Client::from_conf(
        aws_sdk_s3::config::Builder::from(&config).force_path_style(true).build(),
    );
    let store = Arc::new(AwsS3Store::from_client(client));
    TestCtx { use_cases: S3UseCases::new(store), _emulator: emulator }
}
```

Always set the Region and the credentials provider. Without them, the SDK looks in the environment and the test fails, or worse, finds real credentials.

### An integration test

```rust
// crates/s3/tests/s3_embedded.rs
mod common;

use s3::domain::BucketName;

#[tokio::test]
async fn delete_bucket_with_force_empties_it_first() {
    let ctx = common::setup().await;
    let bucket = BucketName::parse("test-bucket").unwrap();

    ctx.use_cases.create_bucket(&bucket).await.unwrap();
    ctx.use_cases.put_object(&bucket, "a/b.txt", b"hi".to_vec(), "text/plain").await.unwrap();

    ctx.use_cases.delete_bucket(&bucket, true).await.unwrap();

    let buckets = ctx.use_cases.list_buckets().await.unwrap();
    assert!(buckets.iter().all(|b| b.name != bucket));
}
```

`unwrap()` is fine in tests.

To test signature handling, turn on authentication:

```rust
use aws_emulator_embedded::{Authentication, AwsEmulatorEmbedded, EmbeddedOptions};
let emulator = AwsEmulatorEmbedded::new(EmbeddedOptions::default().authentication(Authentication::On));
```

## HTTP tests with `oneshot`

```rust
// crates/api/tests/s3_routes.rs
use axum::{body::Body, http::{Request, StatusCode}};
use http_body_util::BodyExt;
use tower::ServiceExt;

#[tokio::test]
async fn invalid_bucket_name_returns_validation_error() {
    let app = api::test_support::app_with_embedded_emulator().await;

    let res = app
        .oneshot(
            Request::post("/api/v1/s3/buckets")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"name":"AB"}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let body: serde_json::Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["error"]["code"], "VALIDATION_FAILED");
}
```

## Fidelity awareness

The emulator isn't perfect. Before writing a test that depends on an unusual behavior, check:
- the per-release fidelity scores (`scores.json.gz` on the releases page);
- `issues/things-that-do-not-work/` in the emulator repo.

If a test fails because of a known emulator gap, mark it `#[ignore = "emulator gap: <issue file>"]` and link the issue. Don't change production code to fit the gap.

## Commands

```bash
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --workspace
```
