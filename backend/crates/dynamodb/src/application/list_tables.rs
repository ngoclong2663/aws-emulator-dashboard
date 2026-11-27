use futures_util::future::join_all;

use super::DynamoDbUseCases;
use crate::{domain::TableDetails, error::DynamoDbError};

impl DynamoDbUseCases {
    /// Every table, described. A table deleted between List and Describe is skipped.
    #[tracing::instrument(skip(self))]
    pub async fn list_tables(&self) -> Result<Vec<TableDetails>, DynamoDbError> {
        let names = self.store.list_table_names().await?;
        let mut tables: Vec<TableDetails> = join_all(names.iter().map(|n| self.store.describe(n)))
            .await
            .into_iter()
            .filter_map(Result::ok)
            .collect();
        tables.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(tables)
    }
}
