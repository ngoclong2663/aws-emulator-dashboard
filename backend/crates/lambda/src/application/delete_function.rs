use super::LambdaUseCases;
use crate::error::LambdaError;

impl LambdaUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_function(&self, name: &str) -> Result<(), LambdaError> {
        self.store.delete(name).await
    }
}
