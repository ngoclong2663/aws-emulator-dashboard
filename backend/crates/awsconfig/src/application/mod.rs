//! AWS Config use cases, all methods on [`ConfigUseCases`].

use std::sync::Arc;

use crate::{
    error::AuditError,
    ports::out::{AccountStore, BucketStore, ConfigStore, SettingsReader},
};

mod reasons;
mod resources;
mod rules;
mod status;
mod writes;

type R<T> = Result<T, AuditError>;

#[derive(Clone)]
pub struct ConfigUseCases {
    config: Arc<dyn ConfigStore>,
    settings: Arc<dyn SettingsReader>,
    buckets: Arc<dyn BucketStore>,
    account: Arc<dyn AccountStore>,
}

impl ConfigUseCases {
    pub fn new(
        config: Arc<dyn ConfigStore>,
        settings: Arc<dyn SettingsReader>,
        buckets: Arc<dyn BucketStore>,
        account: Arc<dyn AccountStore>,
    ) -> Self {
        Self {
            config,
            settings,
            buckets,
            account,
        }
    }
}
