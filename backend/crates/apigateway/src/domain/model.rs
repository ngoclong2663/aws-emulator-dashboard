//! Read models serialize as `web/src/features/apigateway/types.ts`; records are what the
//! adapter reads from AWS, before the console's rules shape them.

use std::collections::BTreeMap;

use serde::{Serialize, Serializer};

pub type Tags = BTreeMap<String, String>;

/// A number as JavaScript writes it in JSON: 1, not 1.0.
pub fn js_number<S: Serializer>(value: &f64, serializer: S) -> Result<S::Ok, S::Error> {
    if value.fract() == 0.0 && value.abs() < 9.0e15 {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

// ---------------------------------------------------------------- read models

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiSummary {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub description: Option<String>,
    pub url: Option<String>,
    pub aws_endpoint: Option<String>,
    pub created: Option<String>,
    pub tags: Tags,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionAccess {
    pub name: String,
    pub arn: String,
    pub exists: bool,
    pub allowed_by: Option<String>,
    pub source_arn: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Throttle {
    #[serde(serialize_with = "js_number")]
    pub rate: f64,
    pub burst: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cors {
    pub allow_origins: Vec<String>,
    pub allow_methods: Vec<String>,
    pub allow_headers: Vec<String>,
    pub expose_headers: Vec<String>,
    pub max_age: Option<i64>,
    pub allow_credentials: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRoute {
    pub id: String,
    pub key: String,
    pub integration_id: Option<String>,
    pub authorization_type: String,
    pub authorizer_id: Option<String>,
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpIntegration {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub uri: Option<String>,
    pub method: Option<String>,
    pub payload_version: Option<String>,
    pub timeout_ms: Option<i64>,
    pub function_name: Option<String>,
    pub routes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpAuthorizer {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub identity_source: Vec<String>,
    pub issuer: Option<String>,
    pub audience: Vec<String>,
    pub function_name: Option<String>,
    pub simple_responses: bool,
    pub payload_version: Option<String>,
    pub ttl: Option<i64>,
    pub routes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteThrottle {
    pub route_key: String,
    #[serde(serialize_with = "js_number")]
    pub rate: f64,
    pub burst: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessLog {
    pub arn: String,
    pub log_group: Option<String>,
    pub format: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpStage {
    pub name: String,
    pub url: String,
    pub auto_deploy: bool,
    pub deployment_id: Option<String>,
    pub throttle: Option<Throttle>,
    pub route_settings: Vec<RouteThrottle>,
    pub access_log: Option<AccessLog>,
    pub variables: Tags,
    pub updated: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub id: String,
    pub status: Option<String>,
    pub auto_deployed: bool,
    pub created: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpApi {
    #[serde(flatten)]
    pub summary: ApiSummary,
    pub cors: Option<Cors>,
    pub routes: Vec<HttpRoute>,
    pub integrations: Vec<HttpIntegration>,
    pub authorizers: Vec<HttpAuthorizer>,
    pub stages: Vec<HttpStage>,
    pub deployments: Vec<Deployment>,
    pub functions: Vec<FunctionAccess>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestIntegration {
    #[serde(rename = "type")]
    pub kind: String,
    pub uri: Option<String>,
    pub http_method: Option<String>,
    pub function_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestMethod {
    pub method: String,
    pub authorization_type: String,
    pub authorizer_id: Option<String>,
    pub api_key_required: bool,
    pub integration: Option<RestIntegration>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestResource {
    pub id: String,
    pub path: String,
    pub parent_id: Option<String>,
    pub methods: Vec<RestMethod>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestAuthorizer {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub identity_source: Option<String>,
    pub function_name: Option<String>,
    pub provider_arns: Vec<String>,
    pub ttl: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MethodThrottle {
    pub path: String,
    #[serde(serialize_with = "js_number")]
    pub rate: f64,
    pub burst: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestStage {
    pub name: String,
    pub url: String,
    pub deployment_id: Option<String>,
    pub variables: Tags,
    pub method_settings: Vec<MethodThrottle>,
    pub created: Option<String>,
    pub updated: Option<String>,
    pub deployed: Vec<String>,
    pub key_required: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Quota {
    pub limit: i64,
    pub period: String,
    pub offset: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct KeyRef {
    pub id: String,
    pub name: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlanRef {
    pub id: String,
    pub name: String,
    pub stages: Vec<String>,
    pub throttle: Option<Throttle>,
    pub quota: Option<Quota>,
    pub keys: Vec<KeyRef>,
}

/// A usage plan with every API stage and key (`allPlans`).
#[derive(Debug, Clone)]
pub struct PlanFull {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub api_stages: Vec<(String, String)>,
    pub throttle: Option<Throttle>,
    pub quota: Option<Quota>,
    pub keys: Vec<KeyRef>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestApi {
    #[serde(flatten)]
    pub summary: ApiSummary,
    pub endpoint_type: Option<String>,
    pub api_key_source: Option<String>,
    pub policy: Option<String>,
    pub resources: Vec<RestResource>,
    pub authorizers: Vec<RestAuthorizer>,
    pub stages: Vec<RestStage>,
    pub deployments: Vec<Deployment>,
    pub plans: Vec<PlanRef>,
    pub functions: Vec<FunctionAccess>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NamedRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ApiKey {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub description: Option<String>,
    pub created: Option<String>,
    pub plans: Vec<NamedRef>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanStage {
    pub api_id: String,
    pub api_name: Option<String>,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsagePlan {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub throttle: Option<Throttle>,
    pub quota: Option<Quota>,
    pub stages: Vec<PlanStage>,
    pub keys: Vec<KeyRef>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UsageDay {
    pub day: String,
    pub used: i64,
    pub remaining: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct KeyUsage {
    pub id: String,
    pub name: String,
    pub days: Vec<UsageDay>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Usage {
    pub plan: String,
    pub start: String,
    pub end: String,
    pub keys: Vec<KeyUsage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CheckResult {
    Pass,
    Fail,
    Info,
}

#[derive(Debug, Clone, Serialize)]
pub struct Check {
    pub step: String,
    pub result: CheckResult,
    pub text: String,
}

impl Check {
    pub fn new(step: &str, result: CheckResult, text: impl Into<String>) -> Self {
        Self {
            step: step.to_owned(),
            result,
            text: text.into(),
        }
    }
    pub fn pass(step: &str, text: impl Into<String>) -> Self {
        Self::new(step, CheckResult::Pass, text)
    }
    pub fn fail(step: &str, text: impl Into<String>) -> Self {
        Self::new(step, CheckResult::Fail, text)
    }
    pub fn info(step: &str, text: impl Into<String>) -> Self {
        Self::new(step, CheckResult::Info, text)
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Header {
    pub name: String,
    pub value: String,
}

/// The emulator's answer to the call.
#[derive(Debug, Clone)]
pub struct Reply {
    pub status: u16,
    pub headers: Vec<Header>,
    pub body: String,
    pub truncated: bool,
    pub ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct RequestResult {
    pub url: String,
    pub status: u16,
    pub headers: Vec<Header>,
    pub body: String,
    pub truncated: bool,
    pub ms: u64,
    pub matched: Option<String>,
    pub checks: Vec<Check>,
    pub verdict: String,
    pub log: Vec<String>,
}

/// What the explanation adds to the reply.
#[derive(Debug, Clone)]
pub struct Explanation {
    pub matched: Option<String>,
    pub checks: Vec<Check>,
    pub verdict: String,
    pub log: Vec<String>,
}

// ---------------------------------------------------------------- records read from AWS

#[derive(Debug, Clone, Default)]
pub struct HttpApiRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub protocol: Option<String>,
    pub description: Option<String>,
    pub endpoint: Option<String>,
    pub created: Option<String>,
    pub tags: Tags,
    pub cors: Option<Cors>,
}

#[derive(Debug, Clone, Default)]
pub struct RouteRecord {
    pub id: Option<String>,
    pub key: Option<String>,
    pub target: Option<String>,
    pub authorization_type: Option<String>,
    pub authorizer_id: Option<String>,
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct IntegrationRecord {
    pub id: Option<String>,
    pub kind: Option<String>,
    pub uri: Option<String>,
    pub method: Option<String>,
    pub payload_version: Option<String>,
    pub timeout_ms: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct AuthorizerRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub kind: Option<String>,
    pub identity_source: Vec<String>,
    pub issuer: Option<String>,
    pub audience: Vec<String>,
    pub uri: Option<String>,
    pub simple_responses: Option<bool>,
    pub payload_version: Option<String>,
    pub ttl: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct StageRecord {
    pub name: Option<String>,
    pub auto_deploy: Option<bool>,
    pub deployment_id: Option<String>,
    pub default_rate: Option<f64>,
    pub default_burst: Option<i64>,
    /// Route key, rate, burst; in the order AWS sends them.
    pub route_settings: Vec<(String, Option<f64>, Option<i64>)>,
    /// Destination ARN and format, when the stage has access log settings.
    pub access_log: Option<(Option<String>, Option<String>)>,
    pub variables: Tags,
    pub updated: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RestApiRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub created: Option<String>,
    pub tags: Tags,
    pub endpoint_type: Option<String>,
    pub api_key_source: Option<String>,
    pub policy: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct MethodIntegrationRecord {
    pub kind: Option<String>,
    pub uri: Option<String>,
    pub http_method: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct MethodRecord {
    pub method: String,
    pub authorization_type: Option<String>,
    pub authorizer_id: Option<String>,
    pub api_key_required: Option<bool>,
    pub integration: Option<MethodIntegrationRecord>,
}

#[derive(Debug, Clone, Default)]
pub struct ResourceRecord {
    pub id: Option<String>,
    pub path: Option<String>,
    pub parent_id: Option<String>,
    pub methods: Vec<MethodRecord>,
}

#[derive(Debug, Clone, Default)]
pub struct RestAuthorizerRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub kind: Option<String>,
    pub identity_source: Option<String>,
    pub uri: Option<String>,
    pub provider_arns: Vec<String>,
    pub ttl: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct RestStageRecord {
    pub name: Option<String>,
    pub deployment_id: Option<String>,
    pub variables: Tags,
    /// Settings key ("*/*", "~1orders/GET"), rate, burst.
    pub method_settings: Vec<(String, f64, i64)>,
    pub created: Option<String>,
    pub updated: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RestDeploymentRecord {
    pub id: Option<String>,
    pub created: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct PlanRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub api_stages: Vec<(Option<String>, Option<String>)>,
    /// Rate and burst, when the plan has a throttle.
    pub throttle: Option<(f64, i64)>,
    /// Limit, period and offset, when the plan has a quota.
    pub quota: Option<(i64, Option<String>, i64)>,
}

#[derive(Debug, Clone, Default)]
pub struct KeyRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub enabled: Option<bool>,
    pub description: Option<String>,
    pub created: Option<String>,
    pub value: Option<String>,
}

// ---------------------------------------------------------------- inputs

/// The request the console sends to an API (`requestSchema`).
#[derive(Debug, Clone)]
pub struct RequestInput {
    pub id: String,
    pub kind: String,
    pub stage: String,
    pub method: String,
    pub path: String,
    pub query: String,
    pub headers: Vec<Header>,
    pub body: String,
}

#[derive(Debug, Clone)]
pub struct CorsInput {
    pub allow_origins: Vec<String>,
    pub allow_methods: Vec<String>,
    pub allow_headers: Vec<String>,
    pub expose_headers: Vec<String>,
    pub max_age: Option<i64>,
    pub allow_credentials: bool,
}

#[derive(Debug, Clone)]
pub struct HttpApiInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub default_stage: bool,
    pub cors: Option<CorsInput>,
}

#[derive(Debug, Clone)]
pub struct RouteInput {
    pub api_id: String,
    pub id: Option<String>,
    pub key: String,
    pub integration_id: Option<String>,
    pub authorization_type: String,
    pub authorizer_id: Option<String>,
    pub scopes: Vec<String>,
}

/// The fields of CreateRoute / UpdateRoute.
#[derive(Debug, Clone)]
pub struct RouteFields {
    pub route_key: String,
    pub target: Option<String>,
    pub authorization_type: String,
    pub authorizer_id: Option<String>,
    pub scopes: Option<Vec<String>>,
}

#[derive(Debug, Clone)]
pub enum IntegrationTarget {
    Lambda {
        function_name: String,
        payload_version: String,
    },
    Http {
        url: String,
        method: String,
    },
}

#[derive(Debug, Clone)]
pub struct IntegrationInput {
    pub api_id: String,
    pub id: Option<String>,
    pub target: IntegrationTarget,
    pub timeout_ms: i64,
}

/// The fields of CreateIntegration / UpdateIntegration.
#[derive(Debug, Clone)]
pub struct IntegrationFields {
    pub kind: String,
    pub uri: String,
    pub method: Option<String>,
    pub payload_version: String,
    pub timeout_ms: i64,
}

#[derive(Debug, Clone)]
pub enum AuthorizerTarget {
    Jwt {
        issuer: String,
        audience: Vec<String>,
    },
    Lambda {
        function_name: String,
        simple_responses: bool,
        ttl: i64,
    },
}

#[derive(Debug, Clone)]
pub struct AuthorizerInput {
    pub api_id: String,
    pub id: Option<String>,
    pub name: String,
    pub identity_source: Vec<String>,
    pub target: AuthorizerTarget,
}

/// The fields of CreateAuthorizer / UpdateAuthorizer.
#[derive(Debug, Clone)]
pub enum AuthorizerFields {
    Jwt {
        name: String,
        identity_source: Vec<String>,
        issuer: String,
        audience: Vec<String>,
    },
    Request {
        name: String,
        identity_source: Vec<String>,
        uri: String,
        simple_responses: bool,
        ttl: i64,
    },
}

#[derive(Debug, Clone)]
pub struct HttpStageInput {
    pub api_id: String,
    pub create: bool,
    pub name: String,
    pub auto_deploy: bool,
    pub throttle: Option<Throttle>,
    pub route_settings: Vec<RouteThrottle>,
    pub access_log_group: Option<String>,
    pub access_log_format: String,
    pub variables: Tags,
}

/// The fields of CreateStage / UpdateStage.
#[derive(Debug, Clone)]
pub struct StageFields {
    pub name: String,
    pub auto_deploy: bool,
    /// None on update: settings without throttle values.
    pub default_throttle: Option<Throttle>,
    /// Route key → throttle; None leaves the routes' settings out of the call.
    pub route_settings: Option<BTreeMap<String, Throttle>>,
    /// Destination ARN and format.
    pub access_log: Option<(String, String)>,
    /// None leaves the variables out of the call.
    pub variables: Option<Tags>,
}

#[derive(Debug, Clone)]
pub struct DeployInput {
    pub id: String,
    pub kind: String,
    pub stage: String,
    pub description: String,
}

#[derive(Debug, Clone)]
pub struct PermissionInput {
    pub id: String,
    pub function_name: String,
}

#[derive(Debug, Clone)]
pub struct RestStageInput {
    pub id: String,
    pub stage: String,
    pub throttle: Option<Throttle>,
}

#[derive(Debug, Clone)]
pub struct KeyInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub enabled: bool,
}

#[derive(Debug, Clone)]
pub struct QuotaInput {
    pub limit: i64,
    pub period: String,
}

#[derive(Debug, Clone)]
pub struct PlanInput {
    pub id: Option<String>,
    pub name: String,
    pub description: String,
    pub throttle: Option<Throttle>,
    pub quota: Option<QuotaInput>,
    pub stages: Vec<(String, String)>,
    pub key_ids: Vec<String>,
}

/// One patch operation of API Gateway (version 1).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Patch {
    pub op: &'static str,
    pub path: String,
    pub value: Option<String>,
}

impl Patch {
    pub fn replace(path: &str, value: impl Into<String>) -> Self {
        Self {
            op: "replace",
            path: path.to_owned(),
            value: Some(value.into()),
        }
    }
    pub fn add(path: &str, value: impl Into<String>) -> Self {
        Self {
            op: "add",
            path: path.to_owned(),
            value: Some(value.into()),
        }
    }
    pub fn remove(path: &str, value: Option<String>) -> Self {
        Self {
            op: "remove",
            path: path.to_owned(),
            value,
        }
    }
}
