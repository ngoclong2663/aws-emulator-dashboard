use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn set_health(
        &self,
        instance_id: &str,
        healthy: bool,
    ) -> Result<(), AutoScalingError> {
        self.store.set_health(instance_id, healthy).await
    }
}
