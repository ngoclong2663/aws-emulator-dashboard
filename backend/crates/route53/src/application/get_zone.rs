use super::Route53UseCases;
use crate::{
    domain::{Vpc, ZoneDetails, rules},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// With its name servers, VPCs, records, what an alias can point at, and tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_zone(&self, id: &str) -> Result<ZoneDetails, Route53Error> {
        let work = async {
            let info = self
                .store
                .zone(id)
                .await?
                .ok_or(Route53Error::ZoneNotFound)?;
            let services = async {
                let (d, b) = tokio::join!(self.store.distributions(), self.store.balancers());
                rules::service_targets(&d, &b)
            };
            let (sets, services, tags) =
                tokio::join!(self.store.records(id), services, self.store.zone_tags(id));
            let (sets, mut tags) = (sets?, tags?);
            let mut alias_targets = services;
            alias_targets.extend(rules::record_targets(id, &sets));
            tags.sort_by(|a, b| a.key.cmp(&b.key));
            Ok(ZoneDetails {
                zone: rules::zone_of(&info.zone),
                name_servers: info.name_servers,
                vpcs: info
                    .vpcs
                    .into_iter()
                    .map(|(region, id)| Vpc { region, id })
                    .collect(),
                records: sets
                    .iter()
                    .map(|r| rules::record_of(r, &alias_targets))
                    .collect(),
                alias_targets,
                tags,
            })
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::Zone))
    }
}
