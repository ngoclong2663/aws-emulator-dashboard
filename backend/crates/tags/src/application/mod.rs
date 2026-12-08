//! Use cases of "Resources by tag", all methods on [`TagsUseCases`].

use std::sync::Arc;

use crate::{
    domain::{Found, rules},
    error::TagsError,
    ports::out::{PriceList, SavedPriceFiles, TagStore},
};

mod cost;
mod design;
mod diagram;
mod list_tagged_resources;
mod list_tags;

#[derive(Clone)]
pub struct TagsUseCases {
    store: Arc<dyn TagStore>,
    prices: Arc<dyn PriceList>,
    saved: Arc<dyn SavedPriceFiles>,
    region: String,
}

impl TagsUseCases {
    /// `region` is the stack's (the emulator's): prices are that region's.
    pub fn new(
        store: Arc<dyn TagStore>,
        prices: Arc<dyn PriceList>,
        saved: Arc<dyn SavedPriceFiles>,
        region: String,
    ) -> Self {
        Self {
            store,
            prices,
            saved,
            region,
        }
    }

    /// Every tagged resource, once each. A deleted NAT gateway is gone, and costs nothing; so is a
    /// key waiting to be deleted.
    async fn everything(&self) -> Result<Vec<Found>, TagsError> {
        let (
            tagged,
            databases,
            caches,
            roles,
            groups,
            distributions,
            zones,
            apis,
            cognito_pools,
            trails,
            file_systems,
            streams,
        ) = tokio::try_join!(
            self.store.tagged(),
            self.store.databases(),
            self.store.caches(),
            self.store.roles(),
            self.store.groups(),
            self.store.distributions(),
            self.store.zones(),
            self.store.apis(),
            self.store.cognito_pools(),
            self.store.trails(),
            self.store.file_systems(),
            self.store.streams(),
        )?;
        let mut all = rules::merge(vec![
            tagged,
            databases,
            caches,
            roles,
            groups,
            distributions,
            zones,
            apis,
            cognito_pools,
            trails,
            file_systems,
            streams,
        ]);
        if all.iter().any(|f| rules::nat_gateway_id(&f.arn).is_some()) {
            let gone = self.store.gone_nat_gateways().await?;
            all.retain(|f| rules::nat_gateway_id(&f.arn).is_none_or(|id| !gone.contains(&id)));
        }
        let keys: Vec<String> = all
            .iter()
            .filter(|f| rules::is_key(&f.arn))
            .map(|f| f.arn.clone())
            .collect();
        if !keys.is_empty() {
            let gone = self.store.gone_keys(&keys).await?;
            all.retain(|f| !gone.contains(&f.arn));
        }
        Ok(all)
    }
}
