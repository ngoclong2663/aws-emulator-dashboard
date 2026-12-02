use super::EventsUseCases;
use crate::{
    domain::{
        Access, Input, QueuePolicy, RuleDetails, Target,
        access::{Request, access_of},
        rules,
    },
    error::EventsError,
};

impl EventsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_rule(&self, bus: &str, name: &str) -> Result<RuleDetails, EventsError> {
        let (rule, role_arn) = self.store.rule(bus, name).await?;
        let mut raw = self.store.targets(bus, name).await?;
        raw.sort_by(|a, b| a.id.cmp(&b.id));
        let mut targets = Vec::new();
        for t in raw {
            let dead = t.dead_letter_arn.as_deref().unwrap_or_default();
            targets.push(Target {
                input: rules::input_kind(&t),
                access: self
                    .access(&t.arn, t.role_arn.as_deref(), &rule.arn)
                    .await?,
                dead_letter_access: self.access(dead, None, &rule.arn).await?,
                id: t.id,
                arn: t.arn,
                role_arn: t.role_arn,
                input_path: t.input_path,
                dead_letter_arn: t.dead_letter_arn,
                retry_attempts: t.retry_attempts,
                max_age_seconds: t.max_age_seconds,
            });
        }
        Ok(RuleDetails {
            failed_last_hour: self.store.failed_last_hour(bus, name).await,
            rule,
            role_arn,
            targets,
        })
    }

    /// A queue of the rule's own account and Region. Others can't be read here.
    async fn access(
        &self,
        arn: &str,
        role_arn: Option<&str>,
        rule_arn: &str,
    ) -> Result<Option<Access>, EventsError> {
        let Some((queue, account_id)) = rules::own_queue(arn, rule_arn) else {
            return Ok(None);
        };
        if role_arn.is_some() {
            return Ok(Some(Access::Unknown));
        }
        let request = Request {
            queue_arn: arn,
            rule_arn,
            account_id,
        };
        Ok(Some(match self.store.queue_policy(queue).await? {
            QueuePolicy::Missing => Access::Missing,
            QueuePolicy::Unreadable => Access::Unknown,
            QueuePolicy::Text(policy) => access_of(policy.as_deref(), &request),
        }))
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_rule_input(
        &self,
        bus: &str,
        rule: &str,
        target: &str,
    ) -> Result<Input, EventsError> {
        let all = self.store.targets(bus, rule).await?;
        let found = all.iter().find(|t| t.id == target);
        found
            .map(rules::input_text)
            .ok_or(EventsError::TargetNotFound)
    }
}
