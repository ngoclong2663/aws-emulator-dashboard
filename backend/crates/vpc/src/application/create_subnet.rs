use super::{VpcUseCases, check_id};
use crate::{
    domain::{NewSubnet, rules},
    error::VpcError,
};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_subnet(
        &self,
        vpc: &str,
        mut subnet: NewSubnet,
    ) -> Result<String, VpcError> {
        check_id("id", "vpc", vpc)?;
        subnet.cidr = rules::sized_cidr(&subnet.cidr, 16, 28)
            .map_err(|m| VpcError::field("cidr", m))?
            .to_string();
        self.store.create_subnet(vpc, &subnet).await
    }
}
