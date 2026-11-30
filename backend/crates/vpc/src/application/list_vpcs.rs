use super::VpcUseCases;
use crate::{domain::VpcSummary, error::VpcError};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_vpcs(&self) -> Result<Vec<VpcSummary>, VpcError> {
        let (vpcs, subnets) = tokio::try_join!(self.store.vpcs(), self.store.subnets(None))?;
        let mut list: Vec<VpcSummary> = vpcs
            .into_iter()
            .map(|v| VpcSummary {
                subnet_count: subnets.iter().filter(|s| s.vpc_id == v.id).count(),
                id: v.id,
                name: v.name,
                cidrs: v.cidrs,
                is_default: v.is_default,
                state: v.state,
            })
            .collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(list)
    }
}
