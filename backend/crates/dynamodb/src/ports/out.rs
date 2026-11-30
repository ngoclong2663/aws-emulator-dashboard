use async_trait::async_trait;

use crate::{
    domain::{
        Item, ItemsPage, KeyAttribute, NewIndex, QueryRequest, StatementResult, StreamView,
        TableDetails, TimeToLive,
    },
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
    async fn create_index(&self, table: &str, index: &NewIndex) -> Result<(), DynamoDbError>;
    async fn delete_index(&self, table: &str, name: &str) -> Result<(), DynamoDbError>;
    async fn ttl(&self, table: &str) -> Result<TimeToLive, DynamoDbError>;
    async fn set_ttl(
        &self,
        table: &str,
        enabled: bool,
        attribute: &str,
    ) -> Result<(), DynamoDbError>;
    /// None turns the stream off.
    async fn set_stream(&self, table: &str, view: Option<StreamView>) -> Result<(), DynamoDbError>;
    async fn set_protection(&self, table: &str, enabled: bool) -> Result<(), DynamoDbError>;
    async fn execute(
        &self,
        statement: &str,
        limit: i32,
        next_token: Option<String>,
    ) -> Result<StatementResult, DynamoDbError>;
}
