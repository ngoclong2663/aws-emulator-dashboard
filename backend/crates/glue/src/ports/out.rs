use async_trait::async_trait;

pub use cloudtrail::ports::out::R;

use crate::domain::{DatabaseRecord, ObjectRecord, PartitionRecord, TableRecord};

/// A page of a list, and the next page's token.
pub type Page<T> = (Vec<T>, Option<String>);

/// The Glue Data Catalog. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait CatalogStore: Send + Sync + 'static {
    async fn databases(&self, token: Option<String>) -> R<Page<DatabaseRecord>>;
    async fn tables(&self, database: &str, token: Option<String>) -> R<Page<TableRecord>>;
    /// GetTable (None when Glue answers without a table).
    async fn table(&self, database: &str, name: &str) -> R<Option<TableRecord>>;
    async fn partitions(
        &self,
        database: &str,
        table: &str,
        token: Option<String>,
    ) -> R<Page<PartitionRecord>>;
    async fn create_database(&self, name: &str, description: Option<&str>) -> R<()>;
    async fn delete_database(&self, name: &str) -> R<()>;
    async fn delete_table(&self, database: &str, name: &str) -> R<()>;
}

/// S3, for the files under a table's location.
#[async_trait]
pub trait FileStore: Send + Sync + 'static {
    /// One page of ListObjectsV2 under a prefix ("" for none), and the next page's token.
    async fn objects(
        &self,
        bucket: &str,
        prefix: &str,
        token: Option<String>,
    ) -> R<Page<ObjectRecord>>;
    /// The first 1,024 bytes of an object, as UTF-8.
    async fn head_text(&self, bucket: &str, key: &str) -> R<String>;
    /// DeleteObjects (quiet), up to 1,000 keys.
    async fn delete(&self, bucket: &str, keys: &[String]) -> R<()>;
}
