use super::LogsUseCases;
use crate::{domain::LogGroup, error::LogsError};

impl LogsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_groups(&self) -> Result<Vec<LogGroup>, LogsError> {
        let mut groups = self.store.groups(None).await?;
        groups.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(groups)
    }
}
