use std::collections::BTreeMap;

use events::domain::Access;
use serde::Serialize;

/// A function as the list shows it. Environment values are never in it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionSummary {
    pub name: String,
    pub arn: String,
    /// None for a container image.
    pub runtime: Option<String>,
    /// Whether the emulator can run it.
    pub runnable: bool,
    pub handler: Option<String>,
    pub memory_mb: i32,
    pub timeout_seconds: i32,
    pub code_size: i64,
    pub last_modified: Option<String>,
    pub description: Option<String>,
    pub package_type: String,
}

/// What the store reads about one function.
#[derive(Debug, Clone)]
pub struct RawFunction {
    pub summary: FunctionSummary,
    pub role: Option<String>,
    pub state: Option<String>,
    pub state_reason: Option<String>,
    pub last_update_status: Option<String>,
    pub environment: BTreeMap<String, String>,
    pub log_group: String,
    pub architectures: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionDetails {
    #[serde(flatten)]
    pub summary: FunctionSummary,
    pub role: Option<String>,
    pub state: Option<String>,
    pub state_reason: Option<String>,
    pub last_update_status: Option<String>,
    /// Only the names: a value may be a secret.
    pub environment_names: Vec<String>,
    pub log_group: String,
    pub architectures: Vec<String>,
    /// Event source mappings: queues and streams that call the function.
    pub mappings: Vec<Mapping>,
    /// EventBridge rules that target it, and whether its policy lets each call it.
    pub rules: Vec<RuleTrigger>,
    pub urls: Vec<FunctionUrl>,
    pub permissions: Vec<Permission>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mapping {
    pub uuid: String,
    pub source_arn: Option<String>,
    pub function_arn: Option<String>,
    pub state: Option<String>,
    pub batch_size: Option<i32>,
    pub last_result: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleTrigger {
    pub bus: String,
    pub name: String,
    pub arn: String,
    pub access: Access,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionUrl {
    pub url: String,
    pub auth_type: String,
}

/// One statement of the function's resource policy.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Permission {
    pub sid: Option<String>,
    pub principal: String,
    pub source_arn: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEvents {
    pub group: String,
    /// False: nothing was ever written, often because the role may not write logs.
    pub exists: bool,
    pub events: Vec<LogEvent>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEvent {
    pub time: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvokeResult {
    pub status_code: i32,
    /// "Unhandled" when the function threw.
    pub function_error: Option<String>,
    pub payload: String,
    /// The end of its log for this call.
    pub log: Option<String>,
}

/// A queue's view: the functions it triggers.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceTrigger {
    pub uuid: String,
    pub function_name: String,
    pub state: Option<String>,
    pub batch_size: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct NewFunction {
    pub name: String,
    pub runtime: String,
    pub handler: String,
    pub role: String,
    pub memory_mb: i32,
    pub timeout_seconds: i32,
    pub description: String,
    pub environment: BTreeMap<String, String>,
}

/// Where the code comes from.
#[derive(Debug, Clone)]
pub enum Code {
    Zip(Vec<u8>),
    S3 { bucket: String, key: String },
}
