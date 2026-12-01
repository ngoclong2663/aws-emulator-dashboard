use super::{RdsUseCases, check};
use crate::{
    domain::{Databases, rules},
    error::RdsError,
};

impl RdsUseCases {
    /// An empty `vpc` means "any".
    #[tracing::instrument(skip(self))]
    pub async fn list_databases(&self, vpc: &str) -> Result<Databases, RdsError> {
        let ok = vpc.is_empty() || rules::is_vpc_id(vpc);
        check(ok, "vpc", "Not a VPC ID")?;
        let (instances, mut clusters, groups) = tokio::try_join!(
            self.store.instances(),
            self.store.clusters(),
            self.store.subnet_groups(),
        )?;
        let here = |id: &Option<String>| vpc.is_empty() || id.as_deref() == Some(vpc);
        let mut instances: Vec<_> = instances.into_iter().map(|i| i.instance).collect();
        instances.retain(|i| here(&i.vpc_id));
        instances.sort_by(|a, b| a.id.cmp(&b.id));
        for c in &mut clusters {
            c.place(&groups);
        }
        let mut clusters: Vec<_> = clusters.into_iter().map(|c| c.cluster).collect();
        clusters.retain(|c| here(&c.vpc_id));
        clusters.sort_by(|a, b| a.id.cmp(&b.id));
        for c in &mut clusters {
            c.members.sort();
        }
        Ok(Databases {
            instances,
            clusters,
        })
    }
}
