use super::DynamoDbUseCases;
use crate::error::DynamoDbError;

impl DynamoDbUseCases {
    /// Live item count: DescribeTable's ItemCount is always 0 in the emulator.
    #[tracing::instrument(skip(self))]
    pub async fn count_items(&self, table: &str) -> Result<u64, DynamoDbError> {
        self.store.count(table).await
    }
}
