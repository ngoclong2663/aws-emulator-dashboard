use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_scheduled(&self, group: &str, name: &str) -> Result<(), AutoScalingError> {
        self.store.delete_scheduled(group, name).await
    }
}
