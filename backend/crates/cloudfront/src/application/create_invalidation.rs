use super::CloudFrontUseCases;
use crate::{domain::Invalidation, error::CloudFrontError};

impl CloudFrontUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_invalidation(
        &self,
        id: &str,
        paths: &[String],
    ) -> Result<Invalidation, CloudFrontError> {
        let made = self.store.create_invalidation(id, paths).await;
        made.map_err(CloudFrontError::worded)
    }
}
