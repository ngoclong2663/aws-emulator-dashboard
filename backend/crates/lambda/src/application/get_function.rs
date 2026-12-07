use events::domain::access::{INVOKE_FUNCTION, Request, access_of};

use super::LambdaUseCases;
use crate::{
    domain::{FunctionDetails, RuleTrigger, rules},
    error::LambdaError,
};

impl LambdaUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_function(&self, name: &str) -> Result<FunctionDetails, LambdaError> {
        let raw = self.store.function(name).await?;
        let arn = raw.summary.arn.clone();
        let policy = self.store.policy(name).await?;
        let mut mappings = self.store.mappings(Some(name), None).await?;
        mappings.sort_by(|a, b| a.source_arn.cmp(&b.source_arn).then(a.uuid.cmp(&b.uuid)));
        let mut urls = self.store.urls(name).await?;
        urls.sort_by(|a, b| a.url.cmp(&b.url));
        let mut found = Vec::new();
        for bus in self.store.buses().await? {
            for rule in self.store.rules_targeting(&bus, &arn).await? {
                let rule_arn = rules::rule_arn(&arn, &bus, &rule);
                let request = Request {
                    resource_arn: &arn,
                    rule_arn: &rule_arn,
                    account_id: rules::account_of(&arn),
                    actions: INVOKE_FUNCTION,
                    service: None,
                };
                found.push(RuleTrigger {
                    access: access_of(policy.as_deref(), &request),
                    bus: bus.clone(),
                    name: rule,
                    arn: rule_arn,
                });
            }
        }
        found.sort_by(|a, b| a.bus.cmp(&b.bus).then(a.name.cmp(&b.name)));
        Ok(FunctionDetails {
            environment_names: raw.environment.keys().cloned().collect(),
            permissions: rules::permissions(policy.as_deref()),
            summary: raw.summary,
            role: raw.role,
            state: raw.state,
            state_reason: raw.state_reason,
            last_update_status: raw.last_update_status,
            log_group: raw.log_group,
            architectures: raw.architectures,
            mappings,
            rules: found,
            urls,
        })
    }
}
