use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    /// With `decrement`, the desired capacity goes down by one and nothing replaces it.
    #[tracing::instrument(skip(self))]
    pub async fn terminate_instance(
        &self,
        instance_id: &str,
        decrement: bool,
    ) -> Result<(), AutoScalingError> {
        self.store.terminate(instance_id, decrement).await
    }
}
