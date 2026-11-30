use super::SecretsUseCases;
use crate::{domain::Secret, error::SecretsError};

impl SecretsUseCases {
    /// Sorted by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_secrets(&self, include_deleted: bool) -> Result<Vec<Secret>, SecretsError> {
        let mut secrets = self.store.list(include_deleted).await?;
        secrets.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(secrets)
    }
}
