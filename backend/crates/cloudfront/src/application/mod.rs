//! CloudFront use cases, all methods on [`CloudFrontUseCases`].

use std::sync::Arc;

use futures::future::join_all;

use crate::{
    domain::{Behavior, Origin, RawDistribution, rules},
    error::CloudFrontError,
    ports::out::{DistributionStore, Edge},
};

mod create_invalidation;
mod get_distribution;
mod list_distributions;
mod request_through;
mod test_function;
mod update_distribution;

#[derive(Clone)]
pub struct CloudFrontUseCases {
    store: Arc<dyn DistributionStore>,
    edge: Arc<dyn Edge>,
    /// The emulator's port, which names its container.
    emulator_port: u16,
}

impl CloudFrontUseCases {
    pub fn new(store: Arc<dyn DistributionStore>, edge: Arc<dyn Edge>, emulator_port: u16) -> Self {
        Self {
            store,
            edge,
            emulator_port,
        }
    }

    async fn distribution_of_id(&self, id: &str) -> Result<RawDistribution, CloudFrontError> {
        self.store
            .distribution(id)
            .await?
            .ok_or(CloudFrontError::DistributionNotFound)
    }

    /// Origins with their bucket checks, behaviours in the order CloudFront tries them (the
    /// default last).
    async fn parts_of(&self, d: &RawDistribution) -> (Vec<Origin>, Vec<Behavior>) {
        let (oac_names, key_group_names) = tokio::join!(
            self.store.access_control_names(),
            self.store.key_group_names()
        );
        let origins = join_all(d.config.origins.iter().map(|o| async {
            let access = match rules::checked_bucket(o) {
                Some(bucket) => {
                    let policy = self.store.bucket_policy(&bucket).await;
                    Some(rules::bucket_access(&policy, &bucket, o, &d.arn))
                }
                None => None,
            };
            rules::origin_of(o, &oac_names, access, &d.arn)
        }))
        .await;
        (origins, rules::behaviors_of(&d.config, &key_group_names))
    }
}
