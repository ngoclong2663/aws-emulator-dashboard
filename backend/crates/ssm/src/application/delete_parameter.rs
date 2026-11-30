use super::SsmUseCases;
use crate::error::SsmError;

impl SsmUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_parameter(&self, name: &str) -> Result<(), SsmError> {
        self.store.delete(name).await
    }
}
