use super::SsmUseCases;
use crate::error::SsmError;

impl SsmUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_parameters(
        &self,
        names: &[String],
    ) -> Result<(u64, Vec<String>), SsmError> {
        self.store.delete_many(names).await
    }
}
