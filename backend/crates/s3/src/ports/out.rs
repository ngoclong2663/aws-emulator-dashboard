use async_trait::async_trait;
use bytes::Bytes;
use futures_util::stream::BoxStream;

use crate::{
    domain::{Bucket, BucketUsage, DeleteFailure, Listing, ObjectBody, ObjectHead},
    error::S3Error,
};

pub type UploadStream<'a> = BoxStream<'a, Result<Bytes, std::io::Error>>;

/// What the S3 module needs from an object store.
#[async_trait]
pub trait ObjectStore: Send + Sync + 'static {
    async fn list_buckets(&self) -> Result<Vec<Bucket>, S3Error>;
    async fn usage(&self, bucket: &str) -> Result<BucketUsage, S3Error>;
    async fn create_bucket(&self, bucket: &str) -> Result<(), S3Error>;
    async fn delete_bucket(&self, bucket: &str) -> Result<(), S3Error>;
    /// Deletes every version and delete marker. Returns how many were removed.
    async fn empty_bucket(&self, bucket: &str) -> Result<u64, S3Error>;
    async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        limit: i32,
        token: Option<String>,
    ) -> Result<Listing, S3Error>;
    async fn keys_under_prefix(&self, bucket: &str, prefix: &str) -> Result<Vec<String>, S3Error>;
    async fn delete_keys(
        &self,
        bucket: &str,
        keys: &[String],
    ) -> Result<(u64, Vec<DeleteFailure>), S3Error>;
    /// Streams the body: one PutObject up to the part size, multipart above it.
    async fn put_stream(
        &self,
        bucket: &str,
        key: &str,
        content_type: &str,
        body: UploadStream<'_>,
    ) -> Result<u64, S3Error>;
    async fn put_empty(&self, bucket: &str, key: &str) -> Result<(), S3Error>;
    async fn head(&self, bucket: &str, key: &str) -> Result<ObjectHead, S3Error>;
    async fn tags(&self, bucket: &str, key: &str) -> Result<Vec<(String, String)>, S3Error>;
    async fn get(
        &self,
        bucket: &str,
        key: &str,
        range: Option<String>,
    ) -> Result<ObjectBody, S3Error>;
}
