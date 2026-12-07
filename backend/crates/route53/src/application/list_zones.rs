use super::Route53UseCases;
use crate::{
    domain::{Zone, rules},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// By name, then ID.
    #[tracing::instrument(skip(self))]
    pub async fn list_zones(&self) -> Result<Vec<Zone>, Route53Error> {
        let work = async {
            let mut zones: Vec<Zone> = self
                .store
                .zones()
                .await?
                .iter()
                .map(rules::zone_of)
                .collect();
            rules::sort_zones(&mut zones);
            Ok(zones)
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::Zone))
    }
}
