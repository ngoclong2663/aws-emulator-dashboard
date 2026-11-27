use super::DynamoDbUseCases;
use crate::{domain::TableDetails, error::DynamoDbError};

impl DynamoDbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_table(&self, table: &str) -> Result<TableDetails, DynamoDbError> {
        self.store.describe(table).await
    }
}
