use futures::future::try_join_all;

use super::{ElbUseCases, check, sorted};
use crate::{
    domain::{TargetGroup, TargetGroupDetails, Use, rules},
    error::ElbError,
};

impl ElbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_target_group(&self, arn: &str) -> Result<TargetGroupDetails, ElbError> {
        check(
            rules::is_target_group_arn(arn),
            "arn",
            "Not a target group ARN",
        )?;
        let mut group = self.store.target_group(arn).await?;
        group.load_balancer_arns.sort();
        let (mut targets, used_by, attributes, tags) = tokio::try_join!(
            self.store.targets(arn),
            self.uses_of(&group),
            self.store.target_group_attributes(arn),
            self.store.tags(arn),
        )?;
        targets.sort_by(|a, b| (&a.id, a.port).cmp(&(&b.id, b.port)));
        Ok(TargetGroupDetails {
            group,
            targets,
            used_by,
            attributes: sorted(attributes),
            tags: sorted(tags),
        })
    }

    /// The rules that forward to the group, on every load balancer that uses it.
    async fn uses_of(&self, group: &TargetGroup) -> Result<Vec<Use>, ElbError> {
        let per_balancer = group.load_balancer_arns.iter().map(|lb| async move {
            let listeners = self.listeners_of(lb).await?;
            Ok::<_, ElbError>(rules::uses_of(&group.arn, lb, &listeners))
        });
        Ok(try_join_all(per_balancer).await?.concat())
    }
}
