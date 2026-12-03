//! Use cases of "Resources by tag", all methods on [`TagsUseCases`].

use std::sync::Arc;

use crate::{
    domain::{Found, rules},
    error::TagsError,
    ports::out::TagStore,
};

mod diagram;
mod list_tagged_resources;
mod list_tags;

#[derive(Clone)]
pub struct TagsUseCases {
    store: Arc<dyn TagStore>,
}

impl TagsUseCases {
    pub fn new(store: Arc<dyn TagStore>) -> Self {
        Self { store }
    }

    /// Every tagged resource, once each.
    async fn everything(&self) -> Result<Vec<Found>, TagsError> {
        let (tagged, databases, caches, roles) = tokio::try_join!(
            self.store.tagged(),
            self.store.databases(),
            self.store.caches(),
            self.store.roles()
        )?;
        Ok(rules::merge(vec![tagged, databases, caches, roles]))
    }
}
