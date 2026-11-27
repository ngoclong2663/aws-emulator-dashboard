# Routing & Middleware

## Root router

```rust
// crates/api/src/router.rs
use std::{sync::Arc, time::Duration};

use axum::{http::{HeaderName, HeaderValue, Method}, routing::get, Router};
use tower::ServiceBuilder;
use tower_governor::{governor::GovernorConfigBuilder, GovernorLayer};
use tower_http::{
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

use crate::{config::AppConfig, state::AppState};

const REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");

pub fn build(state: AppState, config: &AppConfig) -> Router {
    let api = Router::new()
        .route("/health", get(crate::health::handler))
        .nest("/s3", s3::router())
        .nest("/dynamodb", dynamodb::router())
        .nest("/iam", iam::router());

    Router::new()
        .nest("/api/v1", api)
        .layer(
            ServiceBuilder::new()
                .layer(SetRequestIdLayer::new(REQUEST_ID, MakeRequestUuid))
                .layer(TraceLayer::new_for_http())
                .layer(PropagateRequestIdLayer::new(REQUEST_ID))
                .layer(TimeoutLayer::new(Duration::from_secs(30)))
                .layer(RequestBodyLimitLayer::new(config.max_body_bytes))
                .layer(cors(config)),
        )
        .with_state(state)
}

fn cors(config: &AppConfig) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(config.cors_origin.parse::<HeaderValue>().expect("valid CORS origin"))
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers([axum::http::header::CONTENT_TYPE])
}
```

`expect` is fine here: it runs once at startup on config values, not in a request path.

## Rate limiting (mutation routes)

```rust
use tower_governor::{governor::GovernorConfigBuilder, GovernorLayer};

let governor = Arc::new(
    GovernorConfigBuilder::default()
        .per_second(2)   // refill one request every 2 seconds per peer IP
        .burst_size(20)
        .finish()
        .expect("valid governor config"),
);

let mutations = Router::new()
    .route("/buckets", post(handlers::create_bucket))
    .layer(GovernorLayer::new(governor));
```

For a local-only dashboard, rate limiting protects the emulator (2 GiB memory limit) from runaway loops in the UI. Clean old keys with `governor.limiter().retain_recent()` on an interval if the service runs for a long time.

## Validated extractors

```rust
// crates/shared/src/extract.rs
use axum::{
    extract::{FromRequest, FromRequestParts, Json, Query, Request},
    http::request::Parts,
};
use serde::de::DeserializeOwned;
use validator::Validate;

use crate::error::AppError;

/// JSON body that is deserialized and validated before the handler runs.
pub struct ValidatedJson<T>(pub T);

impl<S, T> FromRequest<S> for ValidatedJson<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(value) = Json::<T>::from_request(req, state)
            .await
            .map_err(|e| AppError::bad_request("INVALID_JSON", e.body_text()))?;
        value.validate().map_err(AppError::from_validation)?;
        Ok(Self(value))
    }
}

/// Query string that is deserialized and validated.
pub struct ValidatedQuery<T>(pub T);

impl<S, T> FromRequestParts<S> for ValidatedQuery<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let Query(value) = Query::<T>::from_request_parts(parts, state)
            .await
            .map_err(|e| AppError::bad_request("INVALID_QUERY", e.body_text()))?;
        value.validate().map_err(AppError::from_validation)?;
        Ok(Self(value))
    }
}
```

In axum 0.8, `FromRequest` and `FromRequestParts` use native `async fn` in the trait, with no `#[async_trait]`.

## Handlers

```rust
// crates/s3/src/http/handlers.rs
use axum::{extract::{Path, State}, http::StatusCode, Json};
use shared::{error::AppError, extract::{ValidatedJson, ValidatedQuery}};

use super::{dto::*, S3State};
use crate::domain::BucketName;

pub async fn list_buckets(State(s3): State<S3State>) -> Result<Json<ListBucketsResponse>, AppError> {
    let buckets = s3.use_cases.list_buckets().await?;
    Ok(Json(ListBucketsResponse { buckets: buckets.into_iter().map(Into::into).collect() }))
}

pub async fn create_bucket(
    State(s3): State<S3State>,
    ValidatedJson(body): ValidatedJson<CreateBucketRequest>,
) -> Result<StatusCode, AppError> {
    let name = BucketName::parse(body.name).map_err(AppError::validation_message)?;
    s3.use_cases.create_bucket(&name).await?;
    Ok(StatusCode::CREATED)
}

pub async fn list_objects(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<ListObjectsQuery>,
) -> Result<Json<ListObjectsResponse>, AppError> {
    let bucket = BucketName::parse(bucket).map_err(AppError::validation_message)?;
    let listing = s3
        .use_cases
        .list_objects(&bucket, q.prefix.as_deref().unwrap_or(""), q.token, q.limit.unwrap_or(200))
        .await?;
    Ok(Json(listing.into()))
}
```

Handlers stay thin: extract, convert, call **one** use case, map the result.

## Streaming responses (downloads)

```rust
use axum::body::Body;

pub async fn download(/* ... */) -> Result<axum::response::Response, AppError> {
    let object = s3.use_cases.get_object(&bucket, &key).await?;
    let stream = object.body.into_async_read(); // aws_smithy_types ByteStream
    let body = Body::from_stream(tokio_util::io::ReaderStream::new(stream));
    Ok(axum::response::Response::builder()
        .header("content-type", object.content_type)
        .header("content-length", object.size)
        .body(body)
        .map_err(AppError::internal)?)
}
```
