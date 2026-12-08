use super::AutoScalingUseCases;
use crate::{domain::PolicyInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Create or replace a policy of an existing group; its ARN.
    #[tracing::instrument(skip(self))]
    pub async fn put_policy(&self, input: &PolicyInput) -> Result<String, AutoScalingError> {
        self.group_named(&input.group).await?;
        self.store.put_policy(input).await
    }
}
