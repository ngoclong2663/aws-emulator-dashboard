use std::collections::BTreeMap;

use async_trait::async_trait;

use crate::{
    domain::{
        AuthorizerFields, AuthorizerRecord, CorsInput, Deployment, HttpApiRecord,
        IntegrationFields, IntegrationRecord, KeyRecord, NamedRef, Patch, PlanRecord, Reply,
        RequestInput, ResourceRecord, RestApiRecord, RestAuthorizerRecord, RestDeploymentRecord,
        RestStageRecord, RouteFields, RouteRecord, StageFields, StageRecord, Throttle,
    },
    error::ApiGatewayError,
};

pub type R<T> = Result<T, ApiGatewayError>;

/// API Gateway: HTTP APIs (version 2) and REST APIs (version 1). Errors are the raw AWS failures:
/// the use cases decide what a NotFoundException meant. Lists hold every page, in AWS's order.
#[async_trait]
pub trait GatewayStore: Send + Sync + 'static {
    // HTTP APIs
    async fn http_apis(&self) -> R<Vec<HttpApiRecord>>;
    async fn http_api(&self, id: &str) -> R<HttpApiRecord>;
    async fn routes(&self, api: &str) -> R<Vec<RouteRecord>>;
    async fn integrations(&self, api: &str) -> R<Vec<IntegrationRecord>>;
    async fn authorizers(&self, api: &str) -> R<Vec<AuthorizerRecord>>;
    async fn stages(&self, api: &str) -> R<Vec<StageRecord>>;
    async fn stage(&self, api: &str, name: &str) -> R<StageRecord>;
    async fn deployments(&self, api: &str) -> R<Vec<Deployment>>;

    /// The new API's ID.
    async fn create_http_api(
        &self,
        name: &str,
        description: Option<&str>,
        cors: Option<&CorsInput>,
    ) -> R<String>;
    async fn update_http_api(
        &self,
        id: &str,
        name: &str,
        description: &str,
        cors: Option<&CorsInput>,
    ) -> R<()>;
    async fn delete_cors(&self, id: &str) -> R<()>;
    async fn delete_http_api(&self, id: &str) -> R<()>;
    async fn create_route(&self, api: &str, fields: &RouteFields) -> R<String>;
    async fn update_route(&self, api: &str, id: &str, fields: &RouteFields) -> R<()>;
    async fn delete_route(&self, api: &str, id: &str) -> R<()>;
    async fn create_integration(&self, api: &str, fields: &IntegrationFields) -> R<String>;
    async fn update_integration(&self, api: &str, id: &str, fields: &IntegrationFields) -> R<()>;
    async fn delete_integration(&self, api: &str, id: &str) -> R<()>;
    async fn create_authorizer(&self, api: &str, fields: &AuthorizerFields) -> R<String>;
    async fn update_authorizer(&self, api: &str, id: &str, fields: &AuthorizerFields) -> R<()>;
    async fn delete_authorizer(&self, api: &str, id: &str) -> R<()>;
    async fn create_stage(&self, api: &str, fields: &StageFields) -> R<()>;
    async fn update_stage(&self, api: &str, fields: &StageFields) -> R<()>;
    async fn delete_route_settings(&self, api: &str, stage: &str, route_key: &str) -> R<()>;
    async fn delete_access_log_settings(&self, api: &str, stage: &str) -> R<()>;
    async fn delete_stage(&self, api: &str, name: &str) -> R<()>;
    /// The new deployment's ID.
    async fn deploy_http(&self, api: &str, stage: &str, description: Option<&str>) -> R<String>;

    // REST APIs
    async fn rest_apis(&self) -> R<Vec<RestApiRecord>>;
    async fn rest_api(&self, id: &str) -> R<RestApiRecord>;
    async fn resources(&self, api: &str) -> R<Vec<ResourceRecord>>;
    async fn rest_authorizers(&self, api: &str) -> R<Vec<RestAuthorizerRecord>>;
    async fn rest_stages(&self, api: &str) -> R<Vec<RestStageRecord>>;
    async fn rest_stage(&self, api: &str, name: &str) -> R<RestStageRecord>;
    async fn rest_deployments(&self, api: &str) -> R<Vec<RestDeploymentRecord>>;
    /// The methods a deployment holds, as "GET /orders", and whether each needs an API key there
    /// (GetDeployment with its API summary).
    async fn deployed_methods(&self, api: &str, deployment: &str) -> R<Vec<(String, bool)>>;
    async fn delete_rest_api(&self, id: &str) -> R<()>;
    async fn deploy_rest(&self, api: &str, stage: &str, description: Option<&str>) -> R<String>;
    async fn patch_rest_stage(&self, api: &str, stage: &str, ops: &[Patch]) -> R<()>;

    // API keys and usage plans
    async fn plans(&self) -> R<Vec<PlanRecord>>;
    async fn plan(&self, id: &str) -> R<PlanRecord>;
    /// Every key of a plan.
    async fn plan_keys(&self, plan: &str) -> R<Vec<NamedRef>>;
    /// One page of up to 500 keys, with their values when asked.
    async fn keys(&self, with_values: bool) -> R<Vec<KeyRecord>>;
    async fn key(&self, id: &str) -> R<KeyRecord>;
    async fn create_key(&self, name: &str, description: Option<&str>, enabled: bool) -> R<String>;
    async fn patch_key(&self, id: &str, ops: &[Patch]) -> R<()>;
    async fn delete_key(&self, id: &str) -> R<()>;
    async fn create_plan(
        &self,
        name: &str,
        description: Option<&str>,
        throttle: Option<Throttle>,
        quota: Option<(i64, &str)>,
        stages: &[(String, String)],
    ) -> R<String>;
    async fn patch_plan(&self, id: &str, ops: &[Patch]) -> R<()>;
    async fn add_plan_key(&self, plan: &str, key: &str) -> R<()>;
    async fn remove_plan_key(&self, plan: &str, key: &str) -> R<()>;
    async fn delete_plan(&self, id: &str) -> R<()>;
    /// Each key's [used, remaining] by day, from `start` to `end` (YYYY-MM-DD).
    async fn usage(
        &self,
        plan: &str,
        key: Option<&str>,
        start: &str,
        end: &str,
    ) -> R<BTreeMap<String, Vec<Vec<i64>>>>;
}

/// The Lambda functions behind an API, and their logs.
#[async_trait]
pub trait FunctionStore: Send + Sync + 'static {
    /// The function's ARN (GetFunctionConfiguration).
    async fn function_arn(&self, name: &str) -> R<String>;
    /// The function's resource policy (GetPolicy).
    async fn policy(&self, name: &str) -> R<Option<String>>;
    async fn add_permission(&self, name: &str, statement_id: &str, source_arn: &str) -> R<()>;
    async fn remove_permission(&self, name: &str, statement_id: &str) -> R<()>;
    /// Up to 100 messages of the log group since `start_ms`.
    async fn log_messages(&self, group: &str, start_ms: i64) -> R<Vec<String>>;
}

/// Sends a request to an API on the emulator's main port.
#[async_trait]
pub trait Invoker: Send + Sync + 'static {
    async fn send(&self, url: &str, request: &RequestInput) -> R<Reply>;
}
