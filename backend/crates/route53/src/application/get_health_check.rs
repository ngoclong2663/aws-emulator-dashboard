use futures::future::join_all;

use super::Route53UseCases;
use crate::{
    domain::{HealthCheckDetails, HealthCheckUser, HealthStatus, Observation, health, rules},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// Records in every zone that this check guards.
    async fn users_of(&self, id: &str) -> Result<Vec<HealthCheckUser>, Route53Error> {
        let zones = self.store.zones().await?;
        let per_zone = join_all(zones.iter().map(|z| async move {
            let zone = rules::zone_of(z);
            let records = self.store.records(&zone.id).await.unwrap_or_default();
            records
                .iter()
                .map(|r| rules::record_of(r, &[]))
                .filter(|r| r.health_check_id.as_deref() == Some(id))
                .map(|r| HealthCheckUser {
                    zone_id: zone.id.clone(),
                    zone_name: zone.name.clone(),
                    name: r.name,
                    kind: r.kind,
                    set_id: r.set_id,
                })
                .collect::<Vec<_>>()
        }))
        .await;
        Ok(per_zone.into_iter().flatten().collect())
    }

    /// With each checker's report, the metric, the records it guards and its tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_health_check(&self, id: &str) -> Result<HealthCheckDetails, Route53Error> {
        let work = async {
            let h = self.store.health_check(id).await?;
            let h = h.ok_or_else(|| {
                Route53Error::Internal("GetHealthCheck returned no health check".into())
            })?;
            let calculated = h.kind == "CALCULATED";
            let ids = [id.to_owned()];
            let seen = async {
                if calculated {
                    vec![]
                } else {
                    self.store.observations(id).await
                }
            };
            let (statuses, seen, tags, metric, used_by) = tokio::join!(
                self.health_of(&ids),
                seen,
                self.store.health_tags(&ids),
                self.store.health_metric(id),
                self.users_of(id),
            );
            let (statuses, mut used_by) = (statuses?, used_by?);
            let mut observations: Vec<Observation> = seen
                .iter()
                .map(|o| Observation {
                    region: o.region.clone().unwrap_or_default(),
                    ip: o.ip.clone().unwrap_or_default(),
                    status: o.status.clone().unwrap_or_default(),
                    checked_at: o.checked_at.clone(),
                })
                .collect();
            observations.sort_by(|a, b| a.region.cmp(&b.region));
            let mut tag_list = tags.get(id).cloned().unwrap_or_default();
            let status = statuses.get(id).copied().unwrap_or(HealthStatus::Unknown);
            let check = health::check_of(&h, status, &seen, &tag_list);
            tag_list.sort_by(|a, b| a.key.cmp(&b.key));
            used_by.sort_by_key(|u| format!("{} {}", u.zone_name, u.name));
            Ok(HealthCheckDetails {
                check,
                interval: h.interval,
                failure_threshold: h.failure_threshold,
                children: h.children.clone(),
                health_threshold: h.health_threshold,
                observations,
                metric,
                used_by,
                tags: tag_list,
            })
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::HealthCheck))
    }
}
