use super::DynamoDbUseCases;
use crate::{
    domain::{Item, ItemsPage},
    error::DynamoDbError,
};

impl DynamoDbUseCases {
    #[tracing::instrument(skip(self, start_key))]
    pub async fn scan_items(
        &self,
        table: &str,
        index_name: Option<String>,
        limit: i32,
        start_key: Option<Item>,
    ) -> Result<ItemsPage, DynamoDbError> {
        self.store.scan(table, index_name, limit, start_key).await
    }
}
