use super::DynamoDbUseCases;
use crate::{
    domain::{Item, ItemsPage, QueryRequest, SortCondition, rules::key_condition},
    error::DynamoDbError,
};

pub struct QueryInput {
    pub index_name: Option<String>,
    pub partition_value: String,
    pub sort: Option<SortCondition>,
    pub descending: bool,
    pub limit: i32,
    pub start_key: Option<Item>,
}

impl DynamoDbUseCases {
    /// Query the table or one of its indexes, using that index's own keys.
    #[tracing::instrument(skip(self, input))]
    pub async fn query_items(
        &self,
        table: &str,
        input: QueryInput,
    ) -> Result<ItemsPage, DynamoDbError> {
        let details = self.store.describe(table).await?;
        let (pk, sk) = match &input.index_name {
            Some(name) => {
                let index = details
                    .indexes
                    .iter()
                    .find(|i| &i.name == name)
                    .ok_or_else(|| DynamoDbError::IndexNotFound(name.clone()))?;
                (index.partition_key.clone(), index.sort_key.clone())
            }
            None => (details.partition_key.clone(), details.sort_key.clone()),
        };
        let condition = key_condition(
            &pk,
            sk.as_ref(),
            &input.partition_value,
            input.sort.as_ref(),
        )
        .map_err(DynamoDbError::Invalid)?;
        self.store
            .query(
                table,
                QueryRequest {
                    index_name: input.index_name,
                    condition,
                    descending: input.descending,
                    limit: input.limit,
                    start_key: input.start_key,
                },
            )
            .await
    }
}
