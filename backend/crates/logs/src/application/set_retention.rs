use super::LogsUseCases;
use crate::{domain::RetentionInput, error::LogsError};

impl LogsUseCases {
    /// Days to keep events; None keeps them forever.
    #[tracing::instrument(skip(self))]
    pub async fn set_retention(&self, input: &RetentionInput) -> Result<(), LogsError> {
        self.group_named(&input.group).await?;
        match input.days {
            None => self.store.delete_retention(&input.group).await,
            Some(days) => self.store.put_retention(&input.group, days).await,
        }
    }
}
