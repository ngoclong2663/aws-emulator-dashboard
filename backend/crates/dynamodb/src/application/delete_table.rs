use super::DynamoDbUseCases;
use crate::error::DynamoDbError;

impl DynamoDbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_table(&self, table: &str) -> Result<(), DynamoDbError> {
        self.store.delete(table).await
    }
}
