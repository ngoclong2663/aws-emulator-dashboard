use std::collections::HashMap;

use futures::future::join_all;

use super::Route53UseCases;
use crate::{
    domain::{HealthCheck, HealthStatus, health},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// Each with its status and its checkers' reports, by name (or ID).
    #[tracing::instrument(skip(self))]
    pub async fn list_health_checks(&self) -> Result<Vec<HealthCheck>, Route53Error> {
        let work = async {
            let checks = self.store.health_checks().await?;
            let ids: Vec<String> = checks.iter().map(|h| h.id.clone()).collect();
            let observations = join_all(
                ids.iter()
                    .map(|id| async move { (id.clone(), self.store.observations(id).await) }),
            );
            let (observations, tags) = tokio::join!(observations, self.store.health_tags(&ids));
            let observations: HashMap<_, _> = observations.into_iter().collect();
            let statuses = health::statuses_of(&checks, &observations);
            let mut all: Vec<HealthCheck> = checks
                .iter()
                .map(|h| {
                    let status = statuses
                        .get(&h.id)
                        .copied()
                        .unwrap_or(HealthStatus::Unknown);
                    let seen = observations
                        .get(&h.id)
                        .map(Vec::as_slice)
                        .unwrap_or_default();
                    let tags = tags.get(&h.id).map(Vec::as_slice).unwrap_or_default();
                    health::check_of(h, status, seen, tags)
                })
                .collect();
            let key = |h: &HealthCheck| {
                if h.name.is_empty() {
                    h.id.clone()
                } else {
                    h.name.clone()
                }
            };
            all.sort_by_key(key);
            Ok(all)
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::HealthCheck))
    }
}
