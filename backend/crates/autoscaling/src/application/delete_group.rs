use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    /// With `force`, the group's instances are terminated with it.
    #[tracing::instrument(skip(self))]
    pub async fn delete_group(&self, name: &str, force: bool) -> Result<(), AutoScalingError> {
        self.store.delete_group(name, force).await
    }
}
