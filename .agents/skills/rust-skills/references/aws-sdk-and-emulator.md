# AWS SDK for Rust & AWS Emulator

How to point the AWS SDK for Rust at a locally running AWS Emulator (Docker on macOS, package on Linux). For tests, prefer embedded mode, see [testing.md](testing.md).

## Emulator facts that shape the code

| Fact | What the code must do |
|---|---|
| Endpoint `https://127.0.0.1:<port>` (default 9297) serves **every** service | One endpoint URL for all clients |
| New access keys each start, in `~/.aws/emulator/<port>/emulator_credentials` (INI, `[default]` profile) | Load credentials from that file, and reload after the emulator restarts |
| New self-signed certificate each start, `~/.aws/emulator/<port>/ca.pem` | Trust that CA. Rebuild the HTTP client when the file changes |
| S3 accepts only path-style addresses | `force_path_style(true)`, keep `127.0.0.1` (not `localhost`) |
| Request bodies are capped at 16 MiB; a bucket holds at most 1,000 objects (measured, 1.0.635) | Multipart for big uploads; surface the object limit |
| Some SDK operations add a host prefix (`data-`, `sync-`, ...) | `disable_host_prefix_injection(true)` on those clients |
| One account `000000000000`, one Region per emulator | Region from config (default `us-east-1`) |
| Health endpoint `GET /__admin/health` → `200 ok` | Use for readiness and the dashboard status badge |

Sources: [Pointing your AWS SDK at AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/point-sdk-to-emulator.html), [Getting started with Docker](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html).

## Settings

```rust
// crates/shared/src/aws/emulator.rs
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmulatorSettings {
    pub host: String,       // "127.0.0.1"
    pub port: u16,          // 9297
    pub region: String,     // "us-east-1"
    pub files_dir: PathBuf, // ~/.aws/emulator/<port>
}

impl EmulatorSettings {
    pub fn endpoint_url(&self) -> String {
        format!("https://{}:{}", self.host, self.port)
    }
    pub fn credentials_file(&self) -> PathBuf {
        self.files_dir.join("emulator_credentials")
    }
    pub fn ca_file(&self) -> PathBuf {
        self.files_dir.join("ca.pem")
    }
}
```

## Loading credentials from the emulator's file

```rust
// crates/shared/src/aws/emulator.rs (continued)
use aws_credential_types::Credentials;

#[derive(Debug, thiserror::Error)]
pub enum EmulatorFilesError {
    #[error("emulator files not found in {0}: is the emulator running?")]
    Missing(PathBuf),
    #[error("credentials file is malformed")]
    Malformed,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

pub async fn load_credentials(settings: &EmulatorSettings) -> Result<Credentials, EmulatorFilesError> {
    let path = settings.credentials_file();
    let text = tokio::fs::read_to_string(&path).await.map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => EmulatorFilesError::Missing(settings.files_dir.clone()),
        _ => e.into(),
    })?;
    let value = |key: &str| {
        text.lines()
            .filter_map(|l| l.split_once('='))
            .find(|(k, _)| k.trim() == key)
            .map(|(_, v)| v.trim().to_owned())
    };
    let id = value("aws_access_key_id").ok_or(EmulatorFilesError::Malformed)?;
    let secret = value("aws_secret_access_key").ok_or(EmulatorFilesError::Malformed)?;
    Ok(Credentials::new(id, secret, None, None, "aws-emulator"))
}
```

## Building clients

The SDK's default HTTPS client (rustls) reads extra trust roots from `SSL_CERT_FILE`. The emulator docs use that for Rust. Because the CA changes on each emulator start, build the clients behind a reloadable handle.

```rust
// crates/shared/src/aws/clients.rs
use std::{sync::Arc, time::SystemTime};

use aws_config::{BehaviorVersion, Region};
use tokio::sync::RwLock;

use super::emulator::{load_credentials, EmulatorFilesError, EmulatorSettings};

#[derive(Clone)]
pub struct Clients {
    pub s3: aws_sdk_s3::Client,
    pub dynamodb: aws_sdk_dynamodb::Client,
    pub iam: aws_sdk_iam::Client,
    pub sts: aws_sdk_sts::Client,
}

/// Cheap to clone. Rebuilds the SDK clients when the emulator restarts.
#[derive(Clone)]
pub struct AwsClients {
    settings: EmulatorSettings,
    inner: Arc<RwLock<(Option<SystemTime>, Clients)>>,
}

impl AwsClients {
    pub async fn connect(settings: EmulatorSettings) -> Result<Self, EmulatorFilesError> {
        let clients = build(&settings).await?;
        let stamp = credentials_mtime(&settings).await;
        Ok(Self { settings, inner: Arc::new(RwLock::new((stamp, clients))) })
    }

    /// Returns current clients, rebuilding them if the credentials file changed.
    pub async fn get(&self) -> Result<Clients, EmulatorFilesError> {
        let stamp = credentials_mtime(&self.settings).await;
        {
            let guard = self.inner.read().await;
            if guard.0 == stamp {
                return Ok(guard.1.clone());
            }
        }
        let clients = build(&self.settings).await?;
        *self.inner.write().await = (stamp, clients.clone());
        tracing::info!("emulator restarted: rebuilt AWS clients");
        Ok(clients)
    }
}

async fn credentials_mtime(settings: &EmulatorSettings) -> Option<SystemTime> {
    tokio::fs::metadata(settings.credentials_file()).await.ok()?.modified().ok()
}

async fn build(settings: &EmulatorSettings) -> Result<Clients, EmulatorFilesError> {
    let credentials = load_credentials(settings).await?;
    let config = aws_config::defaults(BehaviorVersion::latest())
        .endpoint_url(settings.endpoint_url())
        .region(Region::new(settings.region.clone()))
        .credentials_provider(credentials)
        .load()
        .await;

    let s3_config = aws_sdk_s3::config::Builder::from(&config)
        .force_path_style(true) // the emulator only serves path-style requests
        .build();

    Ok(Clients {
        s3: aws_sdk_s3::Client::from_conf(s3_config),
        dynamodb: aws_sdk_dynamodb::Client::new(&config),
        iam: aws_sdk_iam::Client::new(&config),
        sts: aws_sdk_sts::Client::new(&config),
    })
}
```

Start the service with `SSL_CERT_FILE=~/.aws/emulator/9297/ca.pem`. If the HTTP client keeps the old trust roots after an emulator restart, build a custom rustls HTTP client from `ca.pem` inside `build()` (`aws-smithy-http-client` with a custom TLS context) so the CA is re-read on every rebuild.

Never fall back to the default credential chain: if `AWS_ENDPOINT_URL` or the emulator files are missing, a default chain could silently use real AWS credentials.

## Mapping SDK errors

```rust
// crates/s3/src/adapters/aws_s3.rs (excerpt)
use aws_sdk_s3::error::{ProvideErrorMetadata, SdkError};

fn map_sdk_error<E>(bucket: &str, err: SdkError<E>) -> S3Error
where
    E: ProvideErrorMetadata + std::error::Error + Send + Sync + 'static,
{
    match &err {
        SdkError::DispatchFailure(_) | SdkError::TimeoutError(_) => {
            return S3Error::EmulatorUnavailable(err.into());
        }
        _ => {}
    }
    match err.code() {
        Some("NoSuchBucket") => S3Error::BucketNotFound(bucket.to_owned()),
        Some("BucketAlreadyOwnedByYou" | "BucketAlreadyExists") => S3Error::BucketAlreadyExists(bucket.to_owned()),
        Some("BucketNotEmpty") => S3Error::BucketNotEmpty(bucket.to_owned()),
        _ => S3Error::Unexpected(err.into()),
    }
}
```

Watch for `NotImplemented` (HTTP 501). The emulator returns it for operations it doesn't support yet. Map it to a clear `501 NOT_IMPLEMENTED_IN_EMULATOR` error, not a 500.

## S3 usage notes

- Always pass `max_keys` (for example 200) to `ListObjectsV2`, and page with `continuation_token`.
- Stream downloads (`GetObject` → `ByteStream` → `Body::from_stream`). Don't use presigned URLs with the emulator.
- Every request body is capped at 16 MiB (HTTP 413 above it; measured on 1.0.635). Upload bigger objects as multipart with 8 MiB parts.
- A bucket holds at most 1,000 objects (measured). Map the `ValidationException` to a clear `BUCKET_OBJECT_LIMIT` error.
- A `Deny` bucket policy is enforced against the emulator's own user (measured), so a policy can lock the service out of a bucket.
- Empty a bucket with `ListObjectVersions` + `DeleteObjects` (up to 1,000 keys per call) before `DeleteBucket`.
