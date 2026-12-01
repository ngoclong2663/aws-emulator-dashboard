use super::RdsUseCases;
use crate::error::RdsError;

impl RdsUseCases {
    /// The emulator accepts security groups that don't exist or belong to another VPC, and without
    /// any it names one that doesn't exist. AWS refuses the first two and takes the VPC's default
    /// group, so both are done here.
    pub(super) async fn groups_for(
        &self,
        subnet_group: &str,
        wanted: Vec<String>,
    ) -> Result<Vec<String>, RdsError> {
        let vpc = if subnet_group.is_empty() {
            self.store.default_vpc().await?.ok_or_else(|| {
                RdsError::field(
                    "subnetGroup",
                    "There is no default VPC: choose a subnet group",
                )
            })?
        } else {
            let groups = self.store.subnet_groups().await?;
            groups
                .into_iter()
                .find(|g| g.name == subnet_group)
                .ok_or_else(|| RdsError::field("subnetGroup", "The subnet group does not exist"))?
                .vpc_id
                .unwrap_or_default()
        };
        let groups = self.store.security_groups(&vpc).await?;
        if !wanted.iter().all(|id| groups.iter().any(|g| &g.id == id)) {
            return Err(RdsError::field(
                "securityGroupIds",
                "Choose security groups of the subnet group's VPC",
            ));
        }
        if !wanted.is_empty() {
            return Ok(wanted);
        }
        let own = groups.into_iter().filter(|g| g.is_default);
        Ok(own.map(|g| g.id).collect())
    }
}
