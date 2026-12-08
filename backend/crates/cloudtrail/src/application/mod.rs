//! CloudTrail use cases, all methods on [`CloudTrailUseCases`].

use std::sync::Arc;

use crate::{
    error::AuditError,
    ports::out::{AccountStore, BucketStore, TrailStore},
};

mod events;
mod trails;
mod writes;

pub use writes::with_policy_details;

type R<T> = Result<T, AuditError>;

#[derive(Clone)]
pub struct CloudTrailUseCases {
    trails: Arc<dyn TrailStore>,
    buckets: Arc<dyn BucketStore>,
    account: Arc<dyn AccountStore>,
}

impl CloudTrailUseCases {
    pub fn new(
        trails: Arc<dyn TrailStore>,
        buckets: Arc<dyn BucketStore>,
        account: Arc<dyn AccountStore>,
    ) -> Self {
        Self {
            trails,
            buckets,
            account,
        }
    }
}
