use async_trait::async_trait;

use crate::{
    domain::{Item, ItemsPage, KeyAttribute, QueryRequest, TableDetails},
    error::DynamoDbError,
};

/// What the DynamoDB module needs from a table store.
#[async_trait]
pub trait TableStore: Send + Sync + 'static {
    async fn list_table_names(&self) -> Result<Vec<String>, DynamoDbError>;
    async fn describe(&self, table: &str) -> Result<TableDetails, DynamoDbError>;
    async fn create(
        &self,
        table: &str,
        partition_key: &KeyAttribute,
        sort_key: Option<&KeyAttribute>,
    ) -> Result<(), DynamoDbError>;
    async fn delete(&self, table: &str) -> Result<(), DynamoDbError>;
    /// Scan with `Select: COUNT`, every page.
    async fn count(&self, table: &str) -> Result<u64, DynamoDbError>;
    async fn scan(
        &self,
        table: &str,
        index_name: Option<String>,
        limit: i32,
        start_key: Option<Item>,
    ) -> Result<ItemsPage, DynamoDbError>;
    async fn query(&self, table: &str, request: QueryRequest) -> Result<ItemsPage, DynamoDbError>;
    async fn put(&self, table: &str, item: Item) -> Result<(), DynamoDbError>;
    /// BatchWriteItem deletes, 25 per request. Returns how many were deleted.
    async fn delete_keys(&self, table: &str, keys: Vec<Item>) -> Result<u64, DynamoDbError>;
}
