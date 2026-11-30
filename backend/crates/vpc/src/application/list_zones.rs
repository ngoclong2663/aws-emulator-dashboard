use super::VpcUseCases;
use crate::{domain::Zone, error::VpcError};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_zones(&self) -> Result<Vec<Zone>, VpcError> {
        let mut zones = self.store.zones().await?;
        zones.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(zones)
    }
}
