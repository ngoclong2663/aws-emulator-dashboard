use super::AutoScalingUseCases;
use crate::{domain::StandbyInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Move instances into standby or out of it.
    #[tracing::instrument(skip(self))]
    pub async fn standby(&self, input: &StandbyInput) -> Result<(), AutoScalingError> {
        self.store.standby(input).await
    }
}
