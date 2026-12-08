use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn set_capacity(&self, name: &str, desired: i32) -> Result<(), AutoScalingError> {
        self.store.set_capacity(name, desired).await
    }
}
