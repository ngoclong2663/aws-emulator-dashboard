use super::SsmUseCases;
use crate::{domain::ParameterVersion, error::SsmError};

impl SsmUseCases {
    /// Newest first.
    #[tracing::instrument(skip(self))]
    pub async fn get_history(&self, name: &str) -> Result<Vec<ParameterVersion>, SsmError> {
        let mut versions = self.store.history(name).await?;
        versions.sort_by_key(|v| std::cmp::Reverse(v.version));
        Ok(versions)
    }
}
