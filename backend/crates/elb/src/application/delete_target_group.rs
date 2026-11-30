use super::{ElbUseCases, check_target_group};
use crate::error::ElbError;

impl ElbUseCases {
    /// Deleting a missing group succeeds, so it is looked up first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_target_group(&self, arn: &str) -> Result<(), ElbError> {
        check_target_group(arn)?;
        self.store.target_group(arn).await?;
        self.store.delete_target_group(arn).await
    }
}
