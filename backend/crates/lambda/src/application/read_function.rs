use std::collections::BTreeMap;

use super::LambdaUseCases;
use crate::{domain::LogEvents, error::LambdaError};

impl LambdaUseCases {
    /// Values may be secrets: only asked for on their own.
    #[tracing::instrument(skip(self))]
    pub async fn get_environment(
        &self,
        name: &str,
    ) -> Result<BTreeMap<String, String>, LambdaError> {
        self.store.environment(name).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_log(&self, name: &str) -> Result<LogEvents, LambdaError> {
        let group = self.store.function(name).await?.log_group;
        let found = self.store.log(&group).await?;
        Ok(LogEvents {
            exists: found.is_some(),
            events: found.unwrap_or_default(),
            group,
        })
    }
}
