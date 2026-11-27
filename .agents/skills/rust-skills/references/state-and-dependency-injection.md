# State & Dependency Injection

There is no DI container in Rust/Axum. We build every dependency once in `bootstrap.rs`, store it in `AppState`, and let handlers pull out only what they need with `State<T>` and `FromRef`.

## AppState and sub-states

```rust
// crates/api/src/state.rs
use axum::extract::FromRef;
use s3::S3State;
use shared::aws::AwsClients;

#[derive(Clone)]
pub struct AppState {
    pub s3: S3State,
    pub aws: AwsClients,
}

// Lets the s3 router (Router<S3State>) run inside Router<AppState>.
impl FromRef<AppState> for S3State {
    fn from_ref(app: &AppState) -> Self {
        app.s3.clone()
    }
}
```

```rust
// crates/s3/src/http/mod.rs
use axum::{routing::{delete, get}, Router};

use crate::S3UseCases;

mod dto;
mod handlers;

#[derive(Clone)]
pub struct S3State {
    pub use_cases: S3UseCases,
}

pub fn router<S>() -> Router<S>
where
    S: Clone + Send + Sync + 'static,
    S3State: axum::extract::FromRef<S>,
{
    Router::new()
        .route("/buckets", get(handlers::list_buckets).post(handlers::create_bucket))
        .route("/buckets/{bucket}", delete(handlers::delete_bucket))
        .route("/buckets/{bucket}/objects", get(handlers::list_objects))
}
```

Axum 0.8 path parameters use `{name}` (and `{*rest}` for wildcards), not `:name`.

## Bootstrap: the composition root

```rust
// crates/api/src/bootstrap.rs
use std::sync::Arc;

use s3::{adapters::AwsS3Store, S3State, S3UseCases};
use shared::aws::AwsClients;

use crate::{config::AppConfig, state::AppState};

pub async fn build_state(config: &AppConfig) -> anyhow::Result<AppState> {
    let aws = AwsClients::connect(config.emulator.clone()).await?;

    // Adapters
    let object_store = Arc::new(AwsS3Store::new(aws.clone()));

    // Use cases
    let s3_use_cases = S3UseCases::new(object_store);

    Ok(AppState {
        s3: S3State { use_cases: s3_use_cases },
        aws,
    })
}
```

Rules:
- `bootstrap.rs` is the **only** place that names concrete adapters.
- Everything inside `AppState` is cheap to clone (`Arc` or a handle that wraps one).
- Never create SDK clients inside handlers or use cases.

## main.rs

```rust
// crates/api/src/main.rs
use tokio::net::TcpListener;

mod bootstrap;
mod config;
mod router;
mod shutdown;
mod state;
mod telemetry;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let config = config::AppConfig::load()?;
    telemetry::init(&config.log);

    let state = bootstrap::build_state(&config).await?;
    let app = router::build(state, &config);

    let listener = TcpListener::bind(config.http.addr()).await?;
    tracing::info!(addr = %listener.local_addr()?, "listening");
    axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>())
        .with_graceful_shutdown(shutdown::signal())
        .await?;
    Ok(())
}
```

`into_make_service_with_connect_info` is required by `tower_governor`'s peer-IP key extractor.

## Config

```rust
// crates/api/src/config.rs
use figment::{providers::{Env, Serialized}, Figment};
use serde::{Deserialize, Serialize};
use shared::aws::EmulatorSettings;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub http: HttpConfig,
    pub emulator: EmulatorSettings,
    pub log: LogConfig,
    pub cors_origin: String,
}

impl AppConfig {
    pub fn load() -> anyhow::Result<Self> {
        let _ = dotenvy::dotenv();
        Ok(Figment::from(Serialized::defaults(AppConfig::default()))
            // APP_HTTP__PORT=8080, APP_EMULATOR__PORT=9297, ...
            .merge(Env::prefixed("APP_").split("__"))
            .extract()?)
    }
}
```

Keep every setting in `AppConfig`. Don't read `std::env::var` anywhere else.
