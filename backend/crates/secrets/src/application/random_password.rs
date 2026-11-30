use super::SecretsUseCases;
use crate::error::SecretsError;

impl SecretsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn random_password(
        &self,
        length: i64,
        exclude_punctuation: bool,
    ) -> Result<String, SecretsError> {
        self.store
            .random_password(length, exclude_punctuation)
            .await
    }
}
