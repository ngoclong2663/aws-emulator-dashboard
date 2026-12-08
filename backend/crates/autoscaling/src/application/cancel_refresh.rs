use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    /// The cancelled refresh's ID.
    #[tracing::instrument(skip(self))]
    pub async fn cancel_refresh(&self, name: &str) -> Result<String, AutoScalingError> {
        self.store.cancel_refresh(name).await
    }
}
