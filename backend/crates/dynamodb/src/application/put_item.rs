use super::DynamoDbUseCases;
use crate::{
    domain::{Item, rules::check_item_keys},
    error::DynamoDbError,
};

impl DynamoDbUseCases {
    /// Creates or replaces an item (PutItem). The item must carry the table's keys.
    #[tracing::instrument(skip(self, item))]
    pub async fn put_item(&self, table: &str, item: Item) -> Result<(), DynamoDbError> {
        let details = self.store.describe(table).await?;
        let keys: Vec<_> = std::iter::once(&details.partition_key)
            .chain(details.sort_key.as_ref())
            .collect();
        check_item_keys(&item, &keys)
            .map_err(|(attribute, kind)| DynamoDbError::MissingKey { attribute, kind })?;
        self.store.put(table, item).await
    }
}
