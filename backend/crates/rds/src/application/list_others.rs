use super::{RdsUseCases, check};
use crate::{
    domain::{Parameter, ParameterGroup, Snapshot, SubnetGroup, rules},
    error::RdsError,
};

impl RdsUseCases {
    /// Newest first.
    #[tracing::instrument(skip(self))]
    pub async fn list_snapshots(&self) -> Result<Vec<Snapshot>, RdsError> {
        let mut found = self.store.snapshots().await?;
        found.sort_by(|a, b| b.created_at.cmp(&a.created_at).then(a.id.cmp(&b.id)));
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_subnet_groups(&self) -> Result<Vec<SubnetGroup>, RdsError> {
        let mut found = self.store.subnet_groups().await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        for group in &mut found {
            group
                .subnets
                .sort_by(|a, b| (&a.zone, &a.id).cmp(&(&b.zone, &b.id)));
        }
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_parameter_groups(&self) -> Result<Vec<ParameterGroup>, RdsError> {
        let mut found = self.store.parameter_groups().await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_parameters(&self, group: &str) -> Result<Vec<Parameter>, RdsError> {
        let ok = rules::is_parameter_group(group);
        check(ok, "name", "Not a parameter group name")?;
        let mut found = self.store.parameters(group).await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }
}
