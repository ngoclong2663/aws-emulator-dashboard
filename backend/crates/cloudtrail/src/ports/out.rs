use async_trait::async_trait;

use crate::{
    domain::{
        EventRecord, Lookup, ObjectRecord, SelectorsRecord, Tag, TrailInput, TrailRecord,
        TrailStatus,
    },
    error::AuditError,
};

pub type R<T> = Result<T, AuditError>;

/// CloudTrail. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait TrailStore: Send + Sync + 'static {
    /// One page of `LookupEvents`, and the next page's token.
    async fn lookup(&self, q: &Lookup) -> R<(Vec<EventRecord>, Option<String>)>;
    /// `DescribeTrails` (without shadow trails), of these names or of all.
    async fn trails(&self, names: Option<&[String]>) -> R<Vec<TrailRecord>>;
    async fn status(&self, name: &str) -> R<TrailStatus>;
    async fn selectors(&self, arn: &str) -> R<SelectorsRecord>;
    /// The tags of one trail.
    async fn tags(&self, arn: &str) -> R<Vec<Tag>>;
    /// The new trail's ARN.
    async fn create(&self, input: &TrailInput) -> R<Option<String>>;
    async fn update(&self, input: &TrailInput) -> R<Option<String>>;
    async fn delete(&self, name: &str) -> R<()>;
    async fn set_logging(&self, name: &str, on: bool) -> R<()>;
    /// One basic selector; `data_values` are S3 object ARNs (None: no data resources).
    async fn put_selectors(
        &self,
        name: &str,
        read_write: &str,
        management: bool,
        data_values: Option<Vec<String>>,
    ) -> R<()>;
}

/// S3, for the bucket a service delivers to.
#[async_trait]
pub trait BucketStore: Send + Sync + 'static {
    /// HeadBucket.
    async fn head(&self, bucket: &str) -> R<()>;
    /// GetBucketPolicy (its error when there is none: NoSuchBucketPolicy).
    async fn policy(&self, bucket: &str) -> R<Option<String>>;
    async fn put_policy(&self, bucket: &str, policy: &str) -> R<()>;
    /// Every object of the bucket (ListObjectsV2, every page).
    async fn objects(&self, bucket: &str) -> R<Vec<ObjectRecord>>;
    async fn object(&self, bucket: &str, key: &str) -> R<Vec<u8>>;
}

/// STS.
#[async_trait]
pub trait AccountStore: Send + Sync + 'static {
    /// The emulator's account ID ("000000000000" when STS doesn't say).
    async fn account(&self) -> R<String>;
}
