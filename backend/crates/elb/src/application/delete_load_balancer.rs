use super::ElbUseCases;
use crate::error::ElbError;

impl ElbUseCases {
    /// Its listeners and rules go with it. Deleting a missing one succeeds, so it is looked up first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_load_balancer(&self, arn: &str) -> Result<(), ElbError> {
        if self.get_load_balancer(arn).await?.deletion_protection {
            return Err(ElbError::conflict(
                "DELETION_PROTECTED",
                "The load balancer has deletion protection. Turn it off first.",
            ));
        }
        self.store.delete_load_balancer(arn).await
    }
}
