use super::EventsUseCases;
use crate::{
    domain::{
        Access, Input, ResourcePolicy, RuleDetails, Target,
        access::{INVOKE_FUNCTION, Request, SEND_TO_QUEUE, access_of},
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

    /// A queue or a function of the rule's own account and Region. Others can't be read here.
    async fn access(
        &self,
        arn: &str,
        role_arn: Option<&str>,
        rule_arn: &str,
    ) -> Result<Option<Access>, EventsError> {
        let Some(own) = rules::own_target(arn, rule_arn) else {
            return Ok(None);
        };
        // A role is used for queues only when given; a function is always called by the rule.
        if role_arn.is_some() && own.kind == rules::TargetKind::Queue {
            return Ok(Some(Access::Unknown));
        }
        let (policy, actions) = match own.kind {
            rules::TargetKind::Queue => (self.store.queue_policy(own.name).await?, SEND_TO_QUEUE),
            rules::TargetKind::Function => {
                (self.store.function_policy(own.name).await?, INVOKE_FUNCTION)
            }
        };
        let request = Request {
            resource_arn: arn,
            rule_arn,
            account_id: own.account_id,
            actions,
            service: None,
        };
        Ok(Some(match policy {
            ResourcePolicy::Missing => Access::Missing,
            ResourcePolicy::Unreadable => Access::Unknown,
            ResourcePolicy::Text(policy) => access_of(policy.as_deref(), &request),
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
