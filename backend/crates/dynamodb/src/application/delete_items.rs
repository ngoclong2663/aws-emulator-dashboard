use super::DynamoDbUseCases;
use crate::{domain::Item, error::DynamoDbError};

impl DynamoDbUseCases {
    #[tracing::instrument(skip(self, keys))]
    pub async fn delete_items(&self, table: &str, keys: Vec<Item>) -> Result<u64, DynamoDbError> {
        if keys.is_empty() {
            return Err(DynamoDbError::Invalid("Select at least one item".into()));
        }
        self.store.delete_keys(table, keys).await
    }
}
