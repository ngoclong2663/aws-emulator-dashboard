use super::SecretsUseCases;
use crate::error::SecretsError;

impl SecretsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn restore_secret(&self, id: &str) -> Result<(), SecretsError> {
        self.store.restore(id).await
    }
}
