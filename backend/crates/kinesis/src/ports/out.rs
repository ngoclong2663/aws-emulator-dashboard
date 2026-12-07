use async_trait::async_trait;

use crate::{
    domain::{
        Consumer, PutRequest, PutResult, ReadRequest, RecordsPage, Shard, StreamMapping, Summary,
        Tag,
    },
    error::KinesisError,
};

type R<T> = Result<T, KinesisError>;

/// What the module needs from Kinesis and Lambda. Lists are unsorted.
#[async_trait]
pub trait StreamStore: Send + Sync + 'static {
    async fn stream_names(&self) -> R<Vec<String>>;
    async fn summary(&self, name: &str) -> R<Summary>;
    async fn shards(&self, name: &str) -> R<Vec<Shard>>;
    async fn consumers(&self, arn: &str) -> R<Vec<Consumer>>;
    /// The Lambda event source mappings that read the stream.
    async fn mappings(&self, arn: &str) -> R<Vec<StreamMapping>>;
    async fn tags(&self, name: &str) -> R<Vec<Tag>>;
    async fn put(&self, request: &PutRequest) -> R<PutResult>;
    /// The shard iterator of a position; None when Kinesis gives none.
    async fn iterator(&self, request: &ReadRequest) -> R<Option<String>>;
    async fn records(&self, iterator: &str, limit: i64) -> R<RecordsPage>;
    /// Up or down, as the hours are more or fewer than now.
    async fn set_retention(&self, name: &str, hours: i64, increase: bool) -> R<()>;
    async fn set_shard_count(&self, name: &str, shards: i64) -> R<()>;
}
