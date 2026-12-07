use super::CloudFrontUseCases;
use crate::{
    domain::{DistributionDetails, ErrorResponse, rules},
    error::CloudFrontError,
};

impl CloudFrontUseCases {
    /// With its origins and their buckets, behaviours, error pages, restriction, invalidations,
    /// the last hour's metrics and tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_distribution(&self, id: &str) -> Result<DistributionDetails, CloudFrontError> {
        let work = async {
            let d = self.distribution_of_id(id).await?;
            let ((origin_list, behaviors), mut invalidations, mut tags, metrics) = tokio::join!(
                self.parts_of(&d),
                self.store.invalidations(id),
                self.store.tags(&d.arn),
                self.store.metrics(id),
            );
            tags.sort_by(|a, b| a.key.cmp(&b.key));
            invalidations.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            let c = &d.config;
            Ok(DistributionDetails {
                distribution: rules::distribution_of(&d, &tags),
                default_root: c.default_root.clone().unwrap_or_default(),
                origin_list,
                behaviors,
                groups: c.groups.clone(),
                errors: c
                    .errors
                    .iter()
                    .map(|e| ErrorResponse {
                        code: e.code,
                        page: e.page.clone().filter(|p| !p.is_empty()),
                        response_code: e.response_code.clone().filter(|r| !r.is_empty()),
                        ttl: e.ttl,
                    })
                    .collect(),
                geo: rules::geo_of(c),
                invalidations,
                metrics: rules::metrics_of(metrics.as_ref()),
                tags,
            })
        };
        work.await.map_err(CloudFrontError::worded)
    }
}
