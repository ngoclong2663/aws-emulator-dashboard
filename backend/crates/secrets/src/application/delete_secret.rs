use super::SecretsUseCases;
use crate::{domain::Deletion, error::SecretsError};

impl SecretsUseCases {
    /// Force delete never reports a missing secret (an AWS rule), so the secret is looked up first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_secret(
        &self,
        id: &str,
        deletion: Deletion,
    ) -> Result<Option<i64>, SecretsError> {
        self.store.describe(id).await?;
        self.store.delete(id, deletion).await
    }
}
