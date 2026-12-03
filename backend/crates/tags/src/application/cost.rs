use std::collections::HashMap;

use super::TagsUseCases;
use crate::{
    domain::{
        TagCost,
        cost::{estimate, keys_of, plan_of},
    },
    error::TagsError,
};

impl TagsUseCases {
    /// What the tagged resources would cost a month on AWS: what they are from the emulator,
    /// prices from AWS's Price List API.
    #[tracing::instrument(skip(self))]
    pub async fn tag_cost(&self, key: &str, value: Option<&str>) -> Result<TagCost, TagsError> {
        let resources = self.list_tagged_resources(key, value).await?;
        let facts = if resources.is_empty() {
            HashMap::new()
        } else {
            self.store.cost_facts(&resources).await?
        };
        let plans: Vec<_> = resources
            .iter()
            .map(|r| plan_of(&r.service, &r.kind, facts.get(&r.arn), &self.region))
            .collect();
        let keys = keys_of(&plans);

        let mut prices = Some(HashMap::new());
        let mut problem = None;
        if !keys.is_empty() {
            problem = self.prices.credentials_problem().await;
            prices = None;
            if problem.is_none() {
                match self.prices.prices(&keys).await {
                    Ok(found) => prices = Some(found),
                    Err(p) => problem = Some(p),
                }
            }
        }
        Ok(estimate(
            resources,
            &plans,
            prices.as_ref(),
            &self.region,
            problem,
        ))
    }
}
