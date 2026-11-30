use super::SecretsUseCases;
use crate::{domain::SecretValue, error::SecretsError};

impl SecretsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_value(&self, id: &str, stage: &str) -> Result<SecretValue, SecretsError> {
        self.store.value(id, stage).await
    }
}
