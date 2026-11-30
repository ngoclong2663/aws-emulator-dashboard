use futures::future::try_join_all;

use super::{ElbUseCases, check, check_vpc};
use crate::{
    domain::{TargetGroup, rules},
    error::ElbError,
};

impl ElbUseCases {
    /// `instance`: only the groups it is registered in. Empty filters match everything.
    #[tracing::instrument(skip(self))]
    pub async fn list_target_groups(
        &self,
        vpc: &str,
        instance: &str,
    ) -> Result<Vec<TargetGroup>, ElbError> {
        check_vpc(vpc)?;
        check(
            instance.is_empty() || rules::is_id("i", instance),
            "instance",
            "Not an instance ID",
        )?;
        let mut groups = self.store.target_groups().await?;
        groups.retain(|g| vpc.is_empty() || g.vpc_id.as_deref() == Some(vpc));
        if !instance.is_empty() {
            groups.retain(|g| g.target_type == "instance");
            let targets = try_join_all(groups.iter().map(|g| self.store.targets(&g.arn))).await?;
            let mut holds = targets
                .iter()
                .map(|list| list.iter().any(|t| t.id == instance));
            groups.retain(|_| holds.next().unwrap_or(false));
        }
        groups.sort_by(|a, b| (&a.name, &a.arn).cmp(&(&b.name, &b.arn)));
        for g in &mut groups {
            g.load_balancer_arns.sort();
        }
        Ok(groups)
    }
}
