use super::{VpcUseCases, check_id};
use crate::{domain::rules, error::VpcError};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_route(
        &self,
        table: &str,
        destination: &str,
        target: &str,
    ) -> Result<(), VpcError> {
        check_id("id", "rtb", table)?;
        let destination =
            rules::sized_cidr(destination, 0, 32).map_err(|m| VpcError::field("destination", m))?;
        if !rules::is_id("igw", target) && !rules::is_id("nat", target) {
            return Err(VpcError::field(
                "target",
                "Choose an internet or NAT gateway",
            ));
        }
        self.store
            .create_route(table, &destination.to_string(), target)
            .await
    }
}
