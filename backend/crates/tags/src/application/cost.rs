use std::collections::HashMap;

use super::TagsUseCases;
use crate::{
    domain::{
        CostEstimate, CostProblem, TagCost,
        cost::{
            EstimateRequestItem, Price, PriceKey, PriceOrigin, estimate, estimate_items, keys_of,
            plan_of, problem, saved_price,
        },
    },
    error::TagsError,
};

type Prices = HashMap<String, Option<Price>>;

impl TagsUseCases {
    /// The prices of these keys, or why there are none. With AWS credentials: AWS's Price List
    /// API. Without, or when AWS refuses or can't be reached: the saved public prices (`make
    /// prices`); a refusal is still reported. Nothing is asked when no key is needed.
    async fn prices_for(
        &self,
        keys: &[PriceKey],
    ) -> (Option<Prices>, Option<CostProblem>, PriceOrigin) {
        if keys.is_empty() {
            return (Some(HashMap::new()), None, PriceOrigin::live());
        }
        let failed = match self.prices.credentials_problem().await {
            Some(problem) => problem,
            None => match self.prices.prices(keys).await {
                Ok(found) => return (Some(found), None, PriceOrigin::live()),
                Err(problem) => problem,
            },
        };
        let no_credentials = failed.code == "NO_CREDENTIALS";
        if let Some((found, saved_on)) = self.saved_prices_of(keys).await {
            let origin = PriceOrigin {
                source: "saved",
                saved_on: Some(saved_on),
            };
            return (Some(found), (!no_credentials).then_some(failed), origin);
        }
        let failed = if no_credentials {
            problem("NO_PRICES")
        } else {
            failed
        };
        (None, Some(failed), PriceOrigin::live())
    }

    /// The saved price of each key, by its ID, and the files' day; None when a key's region has
    /// no saved file.
    async fn saved_prices_of(&self, keys: &[PriceKey]) -> Option<(Prices, String)> {
        let mut prices = HashMap::new();
        let mut saved_on: Option<String> = None;
        for key in keys {
            let region = key
                .filters
                .iter()
                .find(|(field, _)| field == "regionCode")
                .map_or("", |(_, value)| value.as_str());
            let saved = self.saved.saved(region).await?;
            if saved_on.as_ref().is_none_or(|day| saved.saved_on < *day) {
                saved_on = Some(saved.saved_on.clone());
            }
            prices.insert(key.id(), saved_price(&saved, key));
        }
        Some((prices, saved_on.unwrap_or_default()))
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
        let (prices, problem, origin) = self.prices_for(&keys_of(&plans)).await;
        Ok(estimate(
            resources,
            &plans,
            prices.as_ref(),
            &self.region,
            problem,
            &origin,
        ))
    }

    /// What resources that don't exist yet would cost a month on AWS: the caller says what they
    /// are, AWS's prices what they cost.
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
        let (prices, problem, origin) = self.prices_for(&keys_of(&plans)).await;
        estimate_items(items, &plans, prices.as_ref(), region, problem, &origin)
    }
}
