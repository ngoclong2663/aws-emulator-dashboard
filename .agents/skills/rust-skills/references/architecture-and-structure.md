# Architecture & Structure

## Layer diagram

```text
HTTP request
     │
     ▼
┌───────────────────────────────────────────────┐
│ http/ (handlers.rs, dto.rs, mod.rs)           │
│ - Router + extractors (ValidatedJson<T>)      │
│ - Maps DTO ⇄ domain, calls one use case       │
│ - Returns Json<ResponseDto> or AppError       │
└──────────────────────┬────────────────────────┘
                       ▼
┌───────────────────────────────────────────────┐
│ application/ (one file per use case)          │
│ - Business flow, calls ports                  │
│ - Uses domain rules                           │
└───────────┬───────────────────────┬───────────┘
            ▼                       ▼
┌──────────────────────┐ ┌──────────────────────┐
│ domain/              │ │ ports/out.rs         │
│ - Entities, newtypes │ │ - traits the module  │
│ - Pure rules         │ │   needs (ObjectStore)│
└──────────────────────┘ └──────────┬───────────┘
                                    ▼ implemented by
                         ┌──────────────────────┐
                         │ adapters/            │
                         │ - aws_s3.rs (SDK)    │
                         │ - postgres.rs (sqlx) │
                         └──────────────────────┘
```

Dependencies only point **down and inward**. `domain` depends on nothing in the project. `application` depends on `domain` and `ports`. `adapters` depend on `ports` and `domain`. `http` depends on `application` and its own DTOs.

## Domain: entities and newtypes

Use newtypes to make invalid values impossible to construct.

```rust
// crates/s3/src/domain/bucket.rs
use chrono::{DateTime, Utc};

use super::rules::{validate_bucket_name, BucketNameError};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BucketName(String);

impl BucketName {
    pub fn parse(raw: impl Into<String>) -> Result<Self, BucketNameError> {
        let raw = raw.into();
        validate_bucket_name(&raw)?;
        Ok(Self(raw))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone)]
pub struct Bucket {
    pub name: BucketName,
    pub created_at: Option<DateTime<Utc>>,
}
```

## Domain: pure rules

```rust
// crates/s3/src/domain/rules.rs
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum BucketNameError {
    #[error("bucket name must be 3 to 63 characters")]
    Length,
    #[error("bucket name may contain only lowercase letters, digits, dots and hyphens")]
    Charset,
    #[error("bucket name must start and end with a letter or digit")]
    Edges,
    #[error("bucket name must not look like an IP address")]
    IpAddress,
}

pub fn validate_bucket_name(name: &str) -> Result<(), BucketNameError> {
    if !(3..=63).contains(&name.len()) {
        return Err(BucketNameError::Length);
    }
    if !name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-') {
        return Err(BucketNameError::Charset);
    }
    let edge_ok = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    if !edge_ok(name.chars().next()) || !edge_ok(name.chars().last()) {
        return Err(BucketNameError::Edges);
    }
    if name.parse::<std::net::Ipv4Addr>().is_ok() {
        return Err(BucketNameError::IpAddress);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_uppercase() {
        assert_eq!(validate_bucket_name("MyBucket"), Err(BucketNameError::Charset));
    }

    #[test]
    fn accepts_dns_style_name() {
        assert!(validate_bucket_name("my-app.assets-01").is_ok());
    }
}
```

## Ports

```rust
// crates/s3/src/ports/out.rs
use async_trait::async_trait;

use crate::{
    domain::{Bucket, BucketName, ObjectListing},
    error::S3Error,
};

/// What the S3 module needs from an object store.
#[async_trait]
pub trait ObjectStore: Send + Sync + 'static {
    async fn list_buckets(&self) -> Result<Vec<Bucket>, S3Error>;
    async fn create_bucket(&self, name: &BucketName) -> Result<(), S3Error>;
    async fn delete_bucket(&self, name: &BucketName) -> Result<(), S3Error>;
    async fn list_objects(
        &self,
        bucket: &BucketName,
        prefix: &str,
        token: Option<String>,
        limit: i32,
    ) -> Result<ObjectListing, S3Error>;
}
```

Use the `async-trait` crate for ports that are used as `dyn Trait`. Native `async fn` in traits is not object-safe.

## Use cases: one per file

```rust
// crates/s3/src/application/mod.rs
use std::sync::Arc;

use crate::ports::out::ObjectStore;

mod create_bucket;
mod delete_bucket;
mod list_buckets;

#[derive(Clone)]
pub struct S3UseCases {
    store: Arc<dyn ObjectStore>,
}

impl S3UseCases {
    pub fn new(store: Arc<dyn ObjectStore>) -> Self {
        Self { store }
    }
}
```

```rust
// crates/s3/src/application/delete_bucket.rs
use super::S3UseCases;
use crate::{domain::BucketName, error::S3Error};

impl S3UseCases {
    /// Deletes a bucket. With `force`, empties it first (all objects and versions).
    #[tracing::instrument(skip(self), fields(bucket = %name.as_str()))]
    pub async fn delete_bucket(&self, name: &BucketName, force: bool) -> Result<(), S3Error> {
        if force {
            self.store.empty_bucket(name).await?;
        }
        self.store.delete_bucket(name).await
    }
}
```

## Mappers

Map between layers with `From` impls placed in the **outer** layer:
- `adapters/aws_s3.rs`: `impl From<aws_sdk_s3::types::Bucket>`-style conversion functions (SDK type → domain), as private functions there.
- `http/dto.rs`: `impl From<Bucket> for BucketDto` (domain → response DTO).

The domain never knows about DTOs or SDK types.

## Module `lib.rs`

```rust
// crates/s3/src/lib.rs
pub mod adapters;
pub mod application;
pub mod domain;
pub mod error;
pub mod http;
pub mod ports;

pub use application::S3UseCases;
pub use http::{router, S3State};
```
