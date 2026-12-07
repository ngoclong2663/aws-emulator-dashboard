use futures::future::join_all;

use super::CloudFrontUseCases;
use crate::{
    domain::{Distribution, rules},
    error::CloudFrontError,
};

impl CloudFrontUseCases {
    /// By name (or ID).
    #[tracing::instrument(skip(self))]
    pub async fn list_distributions(&self) -> Result<Vec<Distribution>, CloudFrontError> {
        let work = async {
            let items = self.store.list().await?;
            let mut all = join_all(items.iter().map(|d| async move {
                let mut tags = self.store.tags(&d.arn).await;
                tags.sort_by(|a, b| a.key.cmp(&b.key));
                rules::distribution_of(d, &tags)
            }))
            .await;
            rules::sort_distributions(&mut all);
            Ok(all)
        };
        work.await.map_err(CloudFrontError::worded)
    }
}
