use super::AutoScalingUseCases;
use crate::{domain::CompleteHookInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Let an instance waiting on a hook go on (CONTINUE) or be abandoned (ABANDON).
    #[tracing::instrument(skip(self))]
    pub async fn complete_hook(&self, input: &CompleteHookInput) -> Result<(), AutoScalingError> {
        self.store.complete_hook(input).await
    }
}
