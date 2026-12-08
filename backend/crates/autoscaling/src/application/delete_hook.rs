use super::AutoScalingUseCases;
use crate::error::AutoScalingError;

impl AutoScalingUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_hook(&self, group: &str, name: &str) -> Result<(), AutoScalingError> {
        self.store.delete_hook(group, name).await
    }
}
