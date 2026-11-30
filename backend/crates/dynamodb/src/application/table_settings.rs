use super::DynamoDbUseCases;
use crate::{
    domain::{NewIndex, StatementResult, StreamView, TimeToLive, rules::validate_table_name},
    error::DynamoDbError,
};

/// Indexes, TTL, stream, deletion protection and PartiQL.
impl DynamoDbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_index(&self, table: &str, index: NewIndex) -> Result<(), DynamoDbError> {
        // Index names follow the same rules as table names.
        validate_table_name(&index.name).map_err(|m| DynamoDbError::field("name", m))?;
        if index.partition_key.name.is_empty() {
            return Err(DynamoDbError::field(
                "partitionKey",
                "Enter an attribute name",
            ));
        }
        if let Some(sort) = &index.sort_key {
            if sort.name.is_empty() {
                return Err(DynamoDbError::field("sortKey", "Enter an attribute name"));
            }
            if sort.name == index.partition_key.name {
                return Err(DynamoDbError::field(
                    "sortKey",
                    "The sort key must differ from the partition key",
                ));
            }
        }
        self.store.create_index(table, &index).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_index(&self, table: &str, name: &str) -> Result<(), DynamoDbError> {
        self.store.delete_index(table, name).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn ttl(&self, table: &str) -> Result<TimeToLive, DynamoDbError> {
        self.store.ttl(table).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_ttl(
        &self,
        table: &str,
        enabled: bool,
        attribute: &str,
    ) -> Result<(), DynamoDbError> {
        self.store.set_ttl(table, enabled, attribute).await
    }

    /// `None` turns the stream off. Changing the view type means turning it off first.
    #[tracing::instrument(skip(self))]
    pub async fn set_stream(
        &self,
        table: &str,
        view: Option<StreamView>,
    ) -> Result<(), DynamoDbError> {
        self.store.set_stream(table, view).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_protection(&self, table: &str, enabled: bool) -> Result<(), DynamoDbError> {
        self.store.set_protection(table, enabled).await
    }

    /// PartiQL. It can also insert, update and delete.
    #[tracing::instrument(skip_all)]
    pub async fn execute(
        &self,
        statement: &str,
        limit: i32,
        next_token: Option<String>,
    ) -> Result<StatementResult, DynamoDbError> {
        if statement.is_empty() {
            return Err(DynamoDbError::field("statement", "Enter a statement"));
        }
        self.store.execute(statement, limit, next_token).await
    }
}
