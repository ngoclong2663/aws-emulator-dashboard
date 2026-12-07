//! Read models serialize as they are (camelCase), matching `web/src/features/cloudfront/types.ts`.

use std::collections::BTreeMap;

pub use events::domain::Access;
use serde::{Serialize, Serializer};
use serde_json::Value;

/// A number as JavaScript writes it: 194, not 194.0.
pub fn js_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(n) if n.fract() == 0.0 && n.abs() < 9.0e15 => serializer.serialize_i64(*n as i64),
        Some(n) => serializer.serialize_f64(*n),
        None => serializer.serialize_none(),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Distribution {
    pub id: String,
    pub arn: String,
    /// In the emulator 127.0.0.1:<port>, reachable only inside its container.
    pub domain: String,
    pub status: String,
    pub enabled: bool,
    pub comment: String,
    /// The Name tag, if any.
    pub name: String,
    pub aliases: Vec<String>,
    pub origins: i32,
    pub price_class: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AccessControl {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Origin {
    pub id: String,
    pub domain: String,
    /// "s3" or "custom".
    pub kind: &'static str,
    /// For an S3 origin.
    pub bucket: Option<String>,
    pub path: String,
    pub oac: Option<AccessControl>,
    /// The legacy origin access identity, if one is set.
    pub oai: Option<String>,
    /// Whether the bucket policy lets this distribution read; None for a custom origin.
    pub access: Option<Access>,
    /// The statement that lets this distribution read the bucket, when it can't.
    pub statement: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OriginGroup {
    pub id: String,
    pub members: Vec<String>,
    pub status_codes: Vec<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FunctionUse {
    pub event: String,
    pub arn: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LambdaUse {
    pub event: String,
    pub arn: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Behavior {
    /// None for the default behaviour.
    pub path: Option<String>,
    pub origin: String,
    pub viewer_protocol: String,
    /// A managed policy's name, or the policy's ID.
    pub cache_policy: String,
    pub methods: Vec<String>,
    pub functions: Vec<FunctionUse>,
    pub lambdas: Vec<LambdaUse>,
    /// Names of the key groups whose keys sign URLs for this behaviour.
    pub key_groups: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorResponse {
    pub code: i32,
    pub page: Option<String>,
    pub response_code: Option<String>,
    pub ttl: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invalidation {
    pub id: String,
    pub status: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Geo {
    /// "none", "whitelist" or "blacklist".
    #[serde(rename = "type")]
    pub kind: String,
    pub countries: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    #[serde(serialize_with = "js_number")]
    pub requests: Option<f64>,
    #[serde(serialize_with = "js_number")]
    pub error_rate4xx: Option<f64>,
    #[serde(serialize_with = "js_number")]
    pub error_rate5xx: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DistributionDetails {
    #[serde(flatten)]
    pub distribution: Distribution,
    pub default_root: String,
    pub origin_list: Vec<Origin>,
    pub behaviors: Vec<Behavior>,
    pub groups: Vec<OriginGroup>,
    pub errors: Vec<ErrorResponse>,
    pub geo: Geo,
    pub invalidations: Vec<Invalidation>,
    pub metrics: Metrics,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestResult {
    pub url: String,
    pub status: u16,
    pub status_text: String,
    /// X-Cache, Location, Content-Type, Content-Length, Age, Server.
    pub headers: BTreeMap<String, String>,
    /// The first 2 KB, as text.
    pub body: String,
    pub bytes: usize,
    /// The behaviour that matched the path: None is the default one.
    pub behavior: Option<String>,
    pub origin: String,
    /// Why the result is what it is, worked out from the status, the body and the configuration.
    pub explain: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FunctionTest {
    /// What the function returned: a request passed on, or a response it made itself.
    pub output: Value,
    pub error: Option<String>,
    #[serde(serialize_with = "js_number")]
    pub utilization: Option<f64>,
    pub logs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateResult {
    pub id: String,
    pub status: String,
}

// --- What the services send.

#[derive(Debug, Clone, Default)]
pub struct RawOrigin {
    pub id: String,
    pub domain: String,
    pub path: Option<String>,
    pub s3: bool,
    /// Empty when there is none.
    pub oai: String,
    pub oac_id: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RawBehavior {
    /// None for the default behaviour.
    pub path: Option<String>,
    pub origin: String,
    pub viewer_protocol: String,
    pub cache_policy_id: Option<String>,
    pub methods: Vec<String>,
    /// (event, ARN).
    pub functions: Vec<(String, String)>,
    pub lambdas: Vec<(String, String)>,
    pub key_groups_enabled: bool,
    pub key_groups: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RawErrorResponse {
    pub code: i32,
    pub page: Option<String>,
    pub response_code: Option<String>,
    pub ttl: Option<i64>,
}

/// The parts of a distribution's configuration the console reads.
#[derive(Debug, Clone, Default)]
pub struct RawConfig {
    pub enabled: bool,
    pub comment: String,
    pub aliases: Vec<String>,
    pub origins_quantity: i32,
    pub price_class: String,
    pub default_root: Option<String>,
    pub origins: Vec<RawOrigin>,
    /// In the order CloudFront tries them.
    pub behaviors: Vec<RawBehavior>,
    pub default_behavior: Option<RawBehavior>,
    pub groups: Vec<OriginGroup>,
    pub errors: Vec<RawErrorResponse>,
    pub geo_type: Option<String>,
    pub geo_countries: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RawDistribution {
    pub id: String,
    pub arn: String,
    pub domain: String,
    pub status: String,
    pub config: RawConfig,
}

/// A bucket's policy, or why there is none to read.
#[derive(Debug, Clone)]
pub enum BucketPolicy {
    /// None: the bucket has no policy.
    Text(Option<String>),
    Missing,
    Unreadable,
}

/// The last hour's values of each metric; None when CloudWatch didn't answer.
#[derive(Debug, Clone, Default)]
pub struct RawMetrics {
    pub requests: Vec<f64>,
    pub errors4xx: Vec<f64>,
    pub errors5xx: Vec<f64>,
}

#[derive(Debug, Clone, Default)]
pub struct RawFunctionResult {
    pub output: Option<String>,
    pub error: Option<String>,
    pub utilization: Option<String>,
    pub logs: Vec<String>,
}

/// The distribution's answer to a GET.
#[derive(Debug, Clone, Default)]
pub struct Reply {
    pub status: u16,
    pub status_text: String,
    /// The kept headers, and x-amz-request-id.
    pub headers: BTreeMap<String, String>,
    pub body: String,
    pub bytes: usize,
}

// --- Inputs, as the request checks leave them.

#[derive(Debug, Clone)]
pub struct GeoInput {
    pub kind: String,
    pub countries: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct UpdateInput {
    pub id: String,
    pub enabled: Option<bool>,
    pub geo: Option<GeoInput>,
}

#[derive(Debug, Clone)]
pub struct FunctionTestInput {
    pub name: String,
    pub event: String,
    pub method: String,
    pub uri: String,
}
