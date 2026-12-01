//! ElastiCache use cases, all methods on [`ElastiCacheUseCases`].

use std::sync::Arc;

use crate::{error::ElastiCacheError, ports::out::CacheStore};

mod get_cache;
mod list_caches;
mod list_others;

#[derive(Clone)]
pub struct ElastiCacheUseCases {
    store: Arc<dyn CacheStore>,
}

impl ElastiCacheUseCases {
    pub fn new(store: Arc<dyn CacheStore>) -> Self {
        Self { store }
    }
}

fn check(ok: bool, field: &'static str, message: &'static str) -> Result<(), ElastiCacheError> {
    if ok {
        Ok(())
    } else {
        Err(ElastiCacheError::InvalidField { field, message })
    }
}
