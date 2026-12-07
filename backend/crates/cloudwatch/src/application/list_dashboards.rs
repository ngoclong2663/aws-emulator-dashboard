use super::CloudWatchUseCases;
use crate::{domain::Dashboard, error::CloudWatchError};

impl CloudWatchUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_dashboards(&self) -> Result<Vec<Dashboard>, CloudWatchError> {
        let mut found = self.store.dashboards().await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }
}
