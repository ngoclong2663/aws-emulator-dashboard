use super::AutoScalingUseCases;
use crate::{domain::ExecuteInput, error::AutoScalingError};

impl AutoScalingUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn execute_policy(&self, input: &ExecuteInput) -> Result<(), AutoScalingError> {
        self.store.execute_policy(input).await
    }
}
