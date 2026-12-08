use super::AutoScalingUseCases;
use crate::{
    domain::{Activity, GroupDetails, explain::explain_group, trigger::js_cmp},
    error::AutoScalingError,
};

const ACTIVITIES_MAX: i32 = 50;
const REFRESHES_MAX: i32 = 5;

impl AutoScalingUseCases {
    /// One group with its policies (and the alarms that run them), schedule, hooks, warm pool,
    /// refreshes and activities, and why it has its capacity.
    #[tracing::instrument(skip(self))]
    pub async fn get_group(&self, name: &str) -> Result<GroupDetails, AutoScalingError> {
        let group = self.group_named(name).await?;
        let (vpc_id, policies, mut scheduled, mut hooks, warm_pool, refreshes, activities) = tokio::try_join!(
            self.store.vpc_of(&group.subnet_ids),
            self.policies_of(&group),
            self.store.scheduled(name),
            self.store.hooks(name),
            self.store.warm_pool(name),
            self.store.refreshes(name, REFRESHES_MAX),
            self.store.activities(name, ACTIVITIES_MAX),
        )?;
        scheduled.sort_by(|a, b| js_cmp(&a.name, &b.name));
        hooks.sort_by(|a, b| js_cmp(&a.name, &b.name));
        let mut details = GroupDetails {
            group,
            vpc_id,
            policies,
            scheduled,
            hooks,
            warm_pool,
            refreshes,
            activities: activities.into_iter().map(Activity::from).collect(),
            explain: vec![],
        };
        details.explain = explain_group(&details);
        Ok(details)
    }
}
