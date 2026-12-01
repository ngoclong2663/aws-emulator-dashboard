use super::{ElastiCacheUseCases, check};
use crate::{
    domain::{Parameter, ParameterGroup, Snapshot, SubnetGroup, Users, rules},
    error::ElastiCacheError,
};

impl ElastiCacheUseCases {
    /// Newest first.
    #[tracing::instrument(skip(self))]
    pub async fn list_snapshots(&self) -> Result<Vec<Snapshot>, ElastiCacheError> {
        let mut found = self.store.snapshots().await?;
        found.sort_by(|a, b| {
            b.created_at
                .cmp(&a.created_at)
                .then_with(|| a.name.cmp(&b.name))
        });
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_subnet_groups(&self) -> Result<Vec<SubnetGroup>, ElastiCacheError> {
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
    pub async fn list_parameter_groups(&self) -> Result<Vec<ParameterGroup>, ElastiCacheError> {
        let mut found = self.store.parameter_groups().await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_parameters(&self, group: &str) -> Result<Vec<Parameter>, ElastiCacheError> {
        let ok = rules::is_parameter_group(group);
        check(ok, "name", "Not a parameter group name")?;
        let mut found = self.store.parameters(group).await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }

    #[tracing::instrument(skip(self))]
    pub async fn list_users(&self) -> Result<Users, ElastiCacheError> {
        let (mut users, mut groups) =
            tokio::try_join!(self.store.users(), self.store.user_groups())?;
        users.sort_by(|a, b| a.id.cmp(&b.id));
        for user in &mut users {
            user.group_ids.sort();
        }
        groups.sort_by(|a, b| a.id.cmp(&b.id));
        for group in &mut groups {
            group.user_ids.sort();
            group.replication_group_ids.sort();
            group.serverless_cache_ids.sort();
        }
        Ok(Users { users, groups })
    }
}
