# Errors & DTOs

## The error contract

Every error response in `/api/v1` has the same shape. The Next.js frontend depends on it.

```json
{
  "error": {
    "code": "BUCKET_NOT_EMPTY",
    "message": "The bucket you tried to delete is not empty.",
    "details": { "bucket": "my-bucket" }
  }
}
```

- `code`: stable, `SCREAMING_SNAKE_CASE`, safe for the frontend to branch on.
- `message`: readable by a human; no stack traces or SDK internals.
- `details`: optional object (field errors for validation, identifiers for not-found).

## AppError

```rust
// crates/shared/src/error.rs
use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Debug)]
pub struct AppError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub details: Option<Value>,
    /// Root cause, logged but never sent to the client.
    pub source: Option<anyhow::Error>,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    error: ErrorPayload<'a>,
}

#[derive(Serialize)]
struct ErrorPayload<'a> {
    code: &'a str,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<&'a Value>,
}

impl AppError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self { status, code, message: message.into(), details: None, source: None }
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn with_source(mut self, source: impl Into<anyhow::Error>) -> Self {
        self.source = Some(source.into());
        self
    }

    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, code, message)
    }
    pub fn not_found(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, code, message)
    }
    pub fn conflict(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, code, message)
    }
    pub fn unavailable(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, code, message)
    }
    pub fn internal(source: impl Into<anyhow::Error>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Internal server error")
            .with_source(source)
    }

    pub fn validation_message(err: impl std::fmt::Display) -> Self {
        Self::bad_request("VALIDATION_FAILED", err.to_string())
    }

    pub fn from_validation(errors: validator::ValidationErrors) -> Self {
        let fields: serde_json::Map<String, Value> = errors
            .field_errors()
            .iter()
            .map(|(field, errs)| {
                let messages: Vec<String> = errs
                    .iter()
                    .map(|e| e.message.as_ref().map(|m| m.to_string()).unwrap_or_else(|| e.code.to_string()))
                    .collect();
                (field.to_string(), json!(messages))
            })
            .collect();
        Self::bad_request("VALIDATION_FAILED", "Request validation failed")
            .with_details(json!({ "fields": fields }))
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        if self.status.is_server_error() {
            tracing::error!(code = self.code, error = ?self.source, "request failed");
        } else {
            tracing::debug!(code = self.code, message = %self.message, "request rejected");
        }
        let body = ErrorBody {
            error: ErrorPayload { code: self.code, message: &self.message, details: self.details.as_ref() },
        };
        (self.status, Json(body)).into_response()
    }
}
```

## Module errors

Each module has a `thiserror` enum. Adapters return it, and `From` maps it to `AppError` at the HTTP edge.

```rust
// crates/s3/src/error.rs
use shared::error::AppError;

#[derive(Debug, thiserror::Error)]
pub enum S3Error {
    #[error("bucket {0} not found")]
    BucketNotFound(String),
    #[error("bucket {0} already exists")]
    BucketAlreadyExists(String),
    #[error("bucket {0} is not empty")]
    BucketNotEmpty(String),
    #[error("object {key} not found in {bucket}")]
    ObjectNotFound { bucket: String, key: String },
    #[error("emulator unreachable")]
    EmulatorUnavailable(#[source] anyhow::Error),
    #[error("unexpected S3 error")]
    Unexpected(#[source] anyhow::Error),
}

impl From<S3Error> for AppError {
    fn from(err: S3Error) -> Self {
        use serde_json::json;
        match err {
            S3Error::BucketNotFound(b) => AppError::not_found("BUCKET_NOT_FOUND", format!("Bucket {b} does not exist"))
                .with_details(json!({ "bucket": b })),
            S3Error::BucketAlreadyExists(b) => AppError::conflict("BUCKET_ALREADY_EXISTS", format!("Bucket {b} already exists"))
                .with_details(json!({ "bucket": b })),
            S3Error::BucketNotEmpty(b) => AppError::conflict("BUCKET_NOT_EMPTY", format!("Bucket {b} is not empty"))
                .with_details(json!({ "bucket": b })),
            S3Error::ObjectNotFound { bucket, key } => AppError::not_found("OBJECT_NOT_FOUND", "Object does not exist")
                .with_details(json!({ "bucket": bucket, "key": key })),
            S3Error::EmulatorUnavailable(e) => AppError::unavailable("EMULATOR_UNAVAILABLE", "AWS Emulator is not reachable")
                .with_source(e),
            S3Error::Unexpected(e) => AppError::internal(e),
        }
    }
}
```

Handlers then use `?` directly: `s3.use_cases.list_buckets().await?`.

## DTOs

```rust
// crates/s3/src/http/dto.rs
use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::domain::Bucket;

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateBucketRequest {
    #[validate(length(min = 3, max = 63, message = "must be 3 to 63 characters"))]
    pub name: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ListObjectsQuery {
    pub prefix: Option<String>,
    pub token: Option<String>,
    #[validate(range(min = 1, max = 1000))]
    pub limit: Option<i32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BucketDto {
    pub name: String,
    pub created_at: Option<String>,
}

impl From<Bucket> for BucketDto {
    fn from(b: Bucket) -> Self {
        Self { name: b.name.as_str().to_owned(), created_at: b.created_at.map(|t| t.to_rfc3339()) }
    }
}

#[derive(Debug, Serialize)]
pub struct ListBucketsResponse {
    pub buckets: Vec<BucketDto>,
}
```

Rules:
- JSON is `camelCase` on the wire (`#[serde(rename_all = "camelCase")]`), matching the TypeScript frontend.
- Request DTOs: `Deserialize + Validate`. Response DTOs: `Serialize` only.
- DTOs never leave `http/`. Use cases take domain types or plain arguments.
- Domain newtypes (`BucketName::parse`) hold the real rules. `validator` attributes are only a first, cheap check.
