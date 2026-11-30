use super::SecretsUseCases;
use crate::{
    domain::{NewSecret, rules},
    error::SecretsError,
};

impl SecretsUseCases {
    #[tracing::instrument(skip_all)]
    pub async fn create_secret(&self, secret: NewSecret) -> Result<(String, String), SecretsError> {
        rules::validate_name(&secret.name).map_err(|m| SecretsError::field("name", m))?;
        rules::validate_tags(&secret.tags).map_err(|m| SecretsError::field("tags", m))?;
        self.store.create(secret).await
    }
}
