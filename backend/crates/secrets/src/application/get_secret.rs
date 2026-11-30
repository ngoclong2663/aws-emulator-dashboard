use super::SecretsUseCases;
use crate::{domain::Secret, error::SecretsError};

impl SecretsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_secret(&self, id: &str) -> Result<Secret, SecretsError> {
        self.store.describe(id).await
    }
}
