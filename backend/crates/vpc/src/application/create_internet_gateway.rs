use super::{VpcUseCases, check_id};
use crate::error::VpcError;

impl VpcUseCases {
    /// A VPC takes one internet gateway, so this is checked before creating anything.
    #[tracing::instrument(skip(self))]
    pub async fn create_internet_gateway(&self, vpc: &str, name: &str) -> Result<String, VpcError> {
        check_id("id", "vpc", vpc)?;
        self.store.vpc(vpc).await?;
        if !self.store.internet_gateways(vpc).await?.is_empty() {
            return Err(VpcError::conflict(
                "ALREADY_ASSOCIATED",
                "The VPC already has an internet gateway",
            ));
        }
        self.store.create_internet_gateway(vpc, name).await
    }
}
