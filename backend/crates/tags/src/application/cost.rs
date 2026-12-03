use std::collections::HashMap;

use super::TagsUseCases;
use crate::{
    domain::{
        CostEstimate, CostProblem, TagCost,
        cost::{EstimateRequestItem, Price, PriceKey, estimate, estimate_items, keys_of, plan_of},
    },
    error::TagsError,
};

type Prices = HashMap<String, Option<Price>>;

impl TagsUseCases {
    /// The prices of these keys from AWS's Price List API, or why there are none. Nothing is
    /// asked when no key is needed.
    async fn prices_for(&self, keys: &[PriceKey]) -> (Option<Prices>, Option<CostProblem>) {
        if keys.is_empty() {
            return (Some(HashMap::new()), None);
        }
        if let Some(problem) = self.prices.credentials_problem().await {
            return (None, Some(problem));
        }
        match self.prices.prices(keys).await {
            Ok(found) => (Some(found), None),
            Err(problem) => (None, Some(problem)),
        }
    }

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
        let (prices, problem) = self.prices_for(&keys_of(&plans)).await;
        Ok(estimate(
            resources,
            &plans,
            prices.as_ref(),
            &self.region,
            problem,
        ))
    }

    /// What resources that don't exist yet would cost a month on AWS: the caller says what they
    /// are, AWS's Price List API what they cost.
    #[tracing::instrument(skip(self, items))]
    pub async fn estimate_cost(
        &self,
        region: &str,
        items: Vec<EstimateRequestItem>,
    ) -> CostEstimate {
        let plans: Vec<_> = items
            .iter()
            .map(|i| plan_of(&i.service, &i.kind, i.fact.as_ref(), region))
            .collect();
        let (prices, problem) = self.prices_for(&keys_of(&plans)).await;
        estimate_items(items, &plans, prices.as_ref(), region, problem)
    }
}
