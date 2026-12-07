use super::CloudFrontUseCases;
use crate::{
    domain::{UpdateInput, UpdateResult},
    error::CloudFrontError,
};

impl CloudFrontUseCases {
    /// Enabled and geo restriction; only what is sent changes.
    #[tracing::instrument(skip(self))]
    pub async fn update_distribution(
        &self,
        input: &UpdateInput,
    ) -> Result<UpdateResult, CloudFrontError> {
        let status = self
            .store
            .update(&input.id, input.enabled, input.geo.as_ref())
            .await;
        let status = status.map_err(CloudFrontError::worded)?;
        Ok(UpdateResult {
            id: input.id.clone(),
            status,
        })
    }
}
