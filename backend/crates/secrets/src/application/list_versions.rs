use super::SecretsUseCases;
use crate::{domain::SecretVersion, error::SecretsError};

impl SecretsUseCases {
    /// Newest first, including versions that no longer carry a stage.
    #[tracing::instrument(skip(self))]
    pub async fn list_versions(&self, id: &str) -> Result<Vec<SecretVersion>, SecretsError> {
        let mut versions = self.store.versions(id).await?;
        versions.sort_by_key(|v| std::cmp::Reverse(v.created_millis));
        Ok(versions)
    }
}
