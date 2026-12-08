use super::AutoScalingUseCases;
use crate::{domain::HookInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Create or replace a lifecycle hook of an existing group.
    #[tracing::instrument(skip(self))]
    pub async fn put_hook(&self, input: &HookInput) -> Result<(), AutoScalingError> {
        self.group_named(&input.group).await?;
        self.store.put_hook(input).await
    }
}
