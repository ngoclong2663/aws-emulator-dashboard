use super::AutoScalingUseCases;
use crate::{domain::ScheduledInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Create or replace a scheduled action of an existing group.
    #[tracing::instrument(skip(self))]
    pub async fn put_scheduled(&self, input: &ScheduledInput) -> Result<(), AutoScalingError> {
        self.group_named(&input.group).await?;
        self.store.put_scheduled(input).await
    }
}
