use super::DynamoDbUseCases;
use crate::{
    domain::{KeyAttribute, rules::validate_table_name},
    error::DynamoDbError,
};

impl DynamoDbUseCases {
    /// On-demand table with a partition key and an optional sort key.
    #[tracing::instrument(skip(self))]
    pub async fn create_table(
        &self,
        name: &str,
        partition_key: &KeyAttribute,
        sort_key: Option<&KeyAttribute>,
    ) -> Result<(), DynamoDbError> {
        validate_table_name(name).map_err(|m| DynamoDbError::Invalid(m.into()))?;
        if partition_key.name.trim().is_empty() {
            return Err(DynamoDbError::Invalid("Enter an attribute name".into()));
        }
        if sort_key.is_some_and(|sk| sk.name == partition_key.name) {
            return Err(DynamoDbError::Invalid(
                "The sort key must differ from the partition key".into(),
            ));
        }
        self.store.create(name, partition_key, sort_key).await
    }
}
