//! AWS's real Price List API, signed with the user's own AWS credentials (the default chain:
//! AWS_PROFILE, the AWS_* variables, SSO), never the emulator's. It answers in us-east-1 for every
//! region. PRICE_LIST_ENDPOINT points it elsewhere: only for tests, at a stand-in serving AWS's
//! price files.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use async_trait::async_trait;
use aws_config::{BehaviorVersion, Region, SdkConfig, retry::RetryConfig};
use aws_credential_types::provider::ProvideCredentials;
use aws_sdk_pricing::{
    error::ProvideErrorMetadata,
    types::{Filter, FilterType},
};
use futures::future::try_join_all;
use tokio::sync::OnceCell;

use crate::{
    domain::{
        CostProblem,
        cost::{Price, PriceKey, REFUSED, choose_price, problem},
    },
    ports::out::PriceList,
};

const ENDPOINT: &str = "https://api.pricing.us-east-1.amazonaws.com";
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// GetProducts calls at a time.
const AT_ONCE: usize = 4;

pub struct AwsPriceList {
    endpoint: String,
    sdk: OnceCell<(SdkConfig, aws_sdk_pricing::Client)>,
    /// Prices are kept for a day.
    kept: Mutex<HashMap<String, (Instant, Option<Price>)>>,
}

impl Default for AwsPriceList {
    fn default() -> Self {
        Self::new()
    }
}

impl AwsPriceList {
    pub fn new() -> Self {
        let endpoint = std::env::var("PRICE_LIST_ENDPOINT")
            .ok()
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| ENDPOINT.to_owned());
        Self {
            endpoint,
            sdk: OnceCell::new(),
            kept: Mutex::new(HashMap::new()),
        }
    }

    async fn sdk(&self) -> &(SdkConfig, aws_sdk_pricing::Client) {
        self.sdk
            .get_or_init(|| async {
                let config = aws_config::defaults(BehaviorVersion::latest())
                    .region(Region::new("us-east-1"))
                    .endpoint_url(&self.endpoint)
                    .retry_config(RetryConfig::standard().with_max_attempts(3))
                    .load()
                    .await;
                let client = aws_sdk_pricing::Client::new(&config);
                (config, client)
            })
            .await
    }

    async fn fetch(&self, key: &PriceKey) -> Result<Option<Price>, CostProblem> {
        let (_, client) = self.sdk().await;
        let filters = key
            .filters
            .iter()
            .map(|(field, value)| {
                Filter::builder()
                    .r#type(FilterType::TermMatch)
                    .field(field)
                    .value(value)
                    .build()
                    .map_err(|_| problem("PRICE_LIST_FAILED"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let mut list = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = client
                .get_products()
                .service_code(&key.service)
                .set_filters(Some(filters.clone()))
                .format_version("aws_v1")
                .max_results(100)
                .set_next_token(token.clone())
                .send()
                .await
                .map_err(|e| {
                    let refused = e.code().is_some_and(|code| REFUSED.contains(&code));
                    problem(if refused {
                        "ACCESS_DENIED"
                    } else {
                        "PRICE_LIST_FAILED"
                    })
                })?;
            list.extend(page.price_list().iter().cloned());
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                break;
            }
        }
        Ok(choose_price(&list, key.usage.as_deref()))
    }
}

#[async_trait]
impl PriceList for AwsPriceList {
    async fn credentials_problem(&self) -> Option<CostProblem> {
        let (config, _) = self.sdk().await;
        let found = match config.credentials_provider() {
            Some(provider) => provider.provide_credentials().await.is_ok(),
            None => false,
        };
        (!found).then(|| problem("NO_CREDENTIALS"))
    }

    async fn prices(
        &self,
        keys: &[PriceKey],
    ) -> Result<HashMap<String, Option<Price>>, CostProblem> {
        let now = Instant::now();
        let mut prices = HashMap::new();
        let mut missing = Vec::new();
        {
            let kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
            for key in keys {
                match kept.get(&key.id()) {
                    Some((at, price)) if now.duration_since(*at) < DAY => {
                        prices.insert(key.id(), price.clone());
                    }
                    _ => missing.push(key),
                }
            }
        }
        for batch in missing.chunks(AT_ONCE) {
            let found = try_join_all(batch.iter().map(|k| self.fetch(k))).await?;
            let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
            for (key, price) in batch.iter().zip(found) {
                kept.insert(key.id(), (now, price.clone()));
                prices.insert(key.id(), price);
            }
        }
        Ok(prices)
    }
}
