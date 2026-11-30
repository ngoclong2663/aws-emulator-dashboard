use super::SecretsUseCases;
use crate::error::SecretsError;

impl SecretsUseCases {
    /// The new version becomes AWSCURRENT; the one before becomes AWSPREVIOUS.
    #[tracing::instrument(skip(self, value))]
    pub async fn put_value(
        &self,
        id: &str,
        value: String,
    ) -> Result<(String, Vec<String>), SecretsError> {
        self.store.put_value(id, value).await
    }
}
