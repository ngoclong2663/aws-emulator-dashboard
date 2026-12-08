use super::AutoScalingUseCases;
use crate::{domain::RefreshInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// The refresh's ID.
    #[tracing::instrument(skip(self))]
    pub async fn start_refresh(&self, input: &RefreshInput) -> Result<String, AutoScalingError> {
        self.store.start_refresh(input).await
    }
}
