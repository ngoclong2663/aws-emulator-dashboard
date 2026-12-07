use std::collections::HashMap;

use async_trait::async_trait;

use crate::{
    domain::{
        BucketPolicy, GeoInput, Invalidation, RawDistribution, RawFunctionResult, RawMetrics,
        Reply, Tag,
    },
    error::CloudFrontError,
};

type R<T> = Result<T, CloudFrontError>;

/// What the module needs from CloudFront, CloudWatch and S3. Lists are in the order the services
/// send them.
#[async_trait]
pub trait DistributionStore: Send + Sync + 'static {
    /// Every distribution, with the summary's part of its configuration.
    async fn list(&self) -> R<Vec<RawDistribution>>;
    /// None: CloudFront answered without a distribution.
    async fn distribution(&self, id: &str) -> R<Option<RawDistribution>>;
    /// Empty when they can't be read (the same for invalidations and names).
    async fn tags(&self, arn: &str) -> Vec<Tag>;
    /// The latest 20.
    async fn invalidations(&self, id: &str) -> Vec<Invalidation>;
    /// None when CloudWatch didn't answer.
    async fn metrics(&self, id: &str) -> Option<RawMetrics>;
    /// Origin access controls' names, by ID.
    async fn access_control_names(&self) -> HashMap<String, String>;
    /// Key groups' names, by ID.
    async fn key_group_names(&self) -> HashMap<String, String>;
    async fn bucket_policy(&self, bucket: &str) -> BucketPolicy;
    async fn create_invalidation(&self, id: &str, paths: &[String]) -> R<Invalidation>;
    /// The function's ETag (development stage).
    async fn function_etag(&self, name: &str) -> R<Option<String>>;
    async fn test_function(
        &self,
        name: &str,
        etag: Option<&str>,
        event: Vec<u8>,
    ) -> R<RawFunctionResult>;
    /// Enabled and geo restriction, with the ETag CloudFront wants; the new status.
    async fn update(&self, id: &str, enabled: Option<bool>, geo: Option<&GeoInput>) -> R<String>;
}

/// Why a request to a distribution got no reply.
#[derive(Debug)]
pub enum EdgeFailure {
    /// Refused, timed out, reset or unreachable.
    Unreachable,
    /// The certificate was rejected.
    Certificate(String),
    Other(String),
}

/// Requests as a viewer sends them.
#[async_trait]
pub trait Edge: Send + Sync + 'static {
    /// A GET of `path` from `https://<domain>`.
    async fn get(&self, domain: &str, path: &str) -> Result<Reply, EdgeFailure>;
}
