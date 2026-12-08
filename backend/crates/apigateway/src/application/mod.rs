//! API Gateway use cases, all methods on [`ApiGatewayUseCases`].

use std::sync::Arc;

use futures::future::try_join_all;

use crate::{
    domain::{
        Deployment, FunctionAccess, KeyRef, PlanFull, Quota, Throttle,
        collate::locale_cmp,
        rules::{account_of, execute_arn, function_of_uri, permission_for},
    },
    error::ApiGatewayError,
    ports::out::{FunctionStore, GatewayStore, Invoker},
};

mod allow_function;
mod deploy;
mod get_http_api;
mod get_rest_api;
mod http_api;
mod http_authorizers;
mod http_integrations;
mod http_routes;
mod http_stages;
mod keys;
mod list_apis;
mod plans;
mod rest_stage;
mod send_request;

type R<T> = Result<T, ApiGatewayError>;

#[derive(Clone)]
pub struct ApiGatewayUseCases {
    store: Arc<dyn GatewayStore>,
    functions: Arc<dyn FunctionStore>,
    invoker: Arc<dyn Invoker>,
    /// The emulator's main port: `https://127.0.0.1:<port>`.
    endpoint: String,
    region: String,
}

impl ApiGatewayUseCases {
    pub fn new(
        store: Arc<dyn GatewayStore>,
        functions: Arc<dyn FunctionStore>,
        invoker: Arc<dyn Invoker>,
        endpoint: String,
        region: String,
    ) -> Self {
        Self {
            store,
            functions,
            invoker,
            endpoint,
            region,
        }
    }

    /// Whether each function may be called by API Gateway for the given source ARNs.
    async fn function_access(&self, wanted: &Wanted, api_id: &str) -> R<Vec<FunctionAccess>> {
        let mut out = try_join_all(wanted.0.iter().map(|(name, arn, sources)| async move {
            let account = account_of(arn);
            let source_arn = execute_arn(&self.region, &account, api_id, "*");
            let (exists, policy) = self.policy_of(name).await?;
            let arns: Vec<String> = sources
                .iter()
                .map(|s| execute_arn(&self.region, &account, api_id, s))
                .collect();
            Ok::<_, ApiGatewayError>(FunctionAccess {
                name: name.clone(),
                arn: arn.clone(),
                exists,
                allowed_by: if exists {
                    permission_for(policy.as_deref(), &arns)
                } else {
                    None
                },
                source_arn,
            })
        }))
        .await?;
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// Whether the function exists, and its policy.
    async fn policy_of(&self, name: &str) -> R<(bool, Option<String>)> {
        if let Err(e) = self.functions.function_arn(name).await {
            return if e.aws_code() == Some("ResourceNotFoundException") {
                Ok((false, None))
            } else {
                Err(e)
            };
        }
        match self.functions.policy(name).await {
            Ok(p) => Ok((true, p)),
            Err(e) if e.aws_code() == Some("ResourceNotFoundException") => Ok((true, None)),
            Err(e) => Err(e),
        }
    }

    /// Every usage plan with its keys (`allPlans`).
    async fn all_plans(&self) -> R<Vec<PlanFull>> {
        let plans = self.store.plans().await?;
        try_join_all(plans.into_iter().map(|p| async move {
            let id = p.id.clone().unwrap_or_default();
            let mut keys: Vec<KeyRef> = self
                .store
                .plan_keys(&id)
                .await?
                .into_iter()
                .map(|k| KeyRef {
                    id: k.id,
                    name: k.name,
                    enabled: true,
                })
                .collect();
            keys.sort_by(|a, b| locale_cmp(&a.name, &b.name));
            Ok::<_, ApiGatewayError>(PlanFull {
                id,
                name: p.name.unwrap_or_default(),
                description: text(p.description),
                api_stages: p
                    .api_stages
                    .into_iter()
                    .map(|(a, s)| (a.unwrap_or_default(), s.unwrap_or_default()))
                    .collect(),
                throttle: p.throttle.map(|(rate, burst)| Throttle { rate, burst }),
                quota: p.quota.and_then(|(limit, period, offset)| {
                    (limit != 0).then(|| Quota {
                        limit,
                        period: period.unwrap_or_else(|| "DAY".into()),
                        offset,
                    })
                }),
                keys,
            })
        }))
        .await
    }
}

/// The functions an API calls, in the order first seen, with the source ARN parts each is
/// called for.
#[derive(Default)]
pub(crate) struct Wanted(Vec<(String, String, Vec<String>)>);

impl Wanted {
    fn want(&mut self, uri: Option<&str>, sources: Vec<String>) {
        let Some(f) = function_of_uri(uri) else {
            return;
        };
        match self.0.iter_mut().find(|(name, _, _)| *name == f.name) {
            Some(entry) => entry.2.extend(sources),
            None => self.0.push((f.name, f.arn, sources)),
        }
    }
}

/// `text(v)`: an empty string is no value.
pub(crate) fn text(v: Option<String>) -> Option<String> {
    v.filter(|s| !s.is_empty())
}

/// Where the console reaches an API: the emulator's main port. HTTP APIs' $default stage has no
/// path of its own.
pub(crate) fn stage_url(endpoint: &str, id: &str, kind: &str, stage: Option<&str>) -> String {
    let base = format!("{endpoint}/_aws/execute-api/{id}");
    match stage {
        None => base,
        Some("$default") if kind == "http" => base,
        Some(s) => format!("{base}/{s}"),
    }
}

/// `throttleOf`: None when neither limit is set.
pub(crate) fn throttle_of(rate: Option<f64>, burst: Option<i64>) -> Option<Throttle> {
    if rate.is_none() && burst.is_none() {
        None
    } else {
        Some(Throttle {
            rate: rate.unwrap_or(0.0),
            burst: burst.unwrap_or(0),
        })
    }
}

/// Newest first, then by ID.
pub(crate) fn newest_first(list: &mut [Deployment]) {
    list.sort_by(|a, b| {
        locale_cmp(
            b.created.as_deref().unwrap_or_default(),
            a.created.as_deref().unwrap_or_default(),
        )
        .then_with(|| locale_cmp(&a.id, &b.id))
    });
}

/// Milliseconds since the Unix epoch, as `Date.now()`.
pub(crate) fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}
