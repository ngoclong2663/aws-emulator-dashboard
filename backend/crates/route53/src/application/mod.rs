//! Route 53 use cases, all methods on [`Route53UseCases`].

use std::{collections::HashMap, sync::Arc};

use futures::future::join_all;

use crate::{
    domain::{HealthStatus, health},
    error::Route53Error,
    ports::out::ZoneStore,
};

mod change_records;
mod create_health_check;
mod delete_health_check;
mod get_health_check;
mod get_zone;
mod list_health_checks;
mod list_zones;
mod test_record;

#[derive(Clone)]
pub struct Route53UseCases {
    store: Arc<dyn ZoneStore>,
}

impl Route53UseCases {
    pub fn new(store: Arc<dyn ZoneStore>) -> Self {
        Self { store }
    }

    /// The statuses of these checks (and of a calculated check's children), for working out an
    /// answer.
    async fn health_of(
        &self,
        ids: &[String],
    ) -> Result<HashMap<String, HealthStatus>, Route53Error> {
        if ids.is_empty() {
            return Ok(HashMap::new());
        }
        let checks = self.store.health_checks().await?;
        let measured = checks.iter().filter(|h| h.kind != "CALCULATED");
        let seen = join_all(
            measured.map(|h| async { (h.id.clone(), self.store.observations(&h.id).await) }),
        )
        .await;
        Ok(health::statuses_of(&checks, &seen.into_iter().collect()))
    }
}
