//! What AWS Config answers (records) and what the console's API answers (the types of
//! `web/src/features/config/types.ts`, with the same field names and order).

use serde::Serialize;

pub use cloudtrail::domain::{Check, Tag, check};

// ---------- Records ----------

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RecorderRecord {
    pub name: Option<String>,
    pub role_arn: Option<String>,
    pub all_supported: bool,
    pub types: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RecorderStatusRecord {
    pub name: Option<String>,
    pub recording: bool,
    pub last_status: Option<String>,
    pub last_error: Option<String>,
    pub last_start_ms: Option<i64>,
    pub last_stop_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ChannelRecord {
    pub name: Option<String>,
    pub bucket: Option<String>,
    pub prefix: Option<String>,
    pub topic_arn: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RuleRecord {
    pub name: Option<String>,
    pub arn: Option<String>,
    pub description: Option<String>,
    pub owner: String,
    pub identifier: Option<String>,
    /// The first source detail's message type.
    pub message_type: Option<String>,
    pub max_frequency: Option<String>,
    pub scope_types: Vec<String>,
    pub input_parameters: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct EvaluationStatus {
    pub name: Option<String>,
    pub last_success_ms: Option<i64>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct EvaluationRecord {
    pub rule: Option<String>,
    pub resource_type: Option<String>,
    pub resource_id: Option<String>,
    pub compliance: Option<String>,
    pub time_ms: Option<i64>,
    pub annotation: Option<String>,
}

/// One configuration item, read from Config's JSON (its maps keep their order).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ItemRecord {
    pub time_ms: Option<i64>,
    pub status: Option<String>,
    pub configuration: Option<String>,
    /// In Config's order.
    pub supplementary: Vec<(String, String)>,
    pub tags: Vec<(String, String)>,
    pub resource_name: Option<String>,
    pub arn: Option<String>,
}

/// What the password policy asks for.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PasswordPolicy {
    pub uppercase: bool,
    pub lowercase: bool,
    pub symbols: bool,
    pub numbers: bool,
    pub min_length: Option<i64>,
    pub reuse_prevention: Option<i64>,
    pub max_age: Option<i64>,
}

/// What PutConfigRule is sent.
#[derive(Debug, Clone, PartialEq)]
pub struct RuleInput {
    pub name: String,
    pub description: Option<String>,
    pub identifier: String,
    pub scope_types: Vec<String>,
    pub input_parameters: Option<String>,
}

// ---------- The API's answers ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recorder {
    pub name: String,
    pub role_arn: String,
    pub role_name: String,
    pub all_supported: bool,
    pub types: Vec<String>,
    pub recording: bool,
    pub last_status: Option<String>,
    pub last_error: Option<String>,
    pub last_start: Option<String>,
    pub last_stop: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub name: String,
    pub bucket: String,
    pub prefix: Option<String>,
    pub topic_arn: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TypeCount {
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigStatus {
    pub recorder: Option<Recorder>,
    pub channel: Option<Channel>,
    pub counts: Vec<TypeCount>,
    pub rule_count: usize,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub needed_policy: Option<String>,
    pub policy_ok: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuleSummary {
    pub name: String,
    pub arn: String,
    pub owner: String,
    pub identifier: String,
    pub label: String,
    pub compliance: Option<String>,
    pub non_compliant: usize,
    pub last_evaluation: Option<String>,
    pub last_error: Option<String>,
    pub answers: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuleResult {
    #[serde(rename = "type")]
    pub kind: String,
    pub type_label: String,
    pub id: String,
    pub name: String,
    pub compliance: String,
    pub time: Option<String>,
    pub reason: Option<String>,
    pub href: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Param {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    #[serde(flatten)]
    pub summary: RuleSummary,
    pub description: String,
    pub params: Vec<Param>,
    pub scope_types: Vec<String>,
    pub trigger: String,
    pub results: Vec<RuleResult>,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSummary {
    #[serde(rename = "type")]
    pub kind: String,
    pub type_label: String,
    pub id: String,
    pub name: String,
    pub href: Option<String>,
    pub compliance: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ResourceList {
    pub resources: Vec<ResourceSummary>,
    pub types: Vec<TypeCount>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ConfigItem {
    pub time: Option<String>,
    pub status: String,
    pub configuration: Option<String>,
    pub supplementary: Option<String>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ResourceRuleResult {
    pub rule: String,
    pub compliance: String,
    pub time: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Resource {
    #[serde(flatten)]
    pub summary: ResourceSummary,
    pub arn: Option<String>,
    pub history: Vec<ConfigItem>,
    pub rules: Vec<ResourceRuleResult>,
}

// ---------- Requests, checked ----------

#[derive(Debug, Clone, PartialEq)]
pub struct SetupBody {
    pub role_arn: String,
    pub bucket: String,
    pub prefix: String,
    pub start: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RuleBody {
    pub name: String,
    pub identifier: String,
    /// In JavaScript's key order.
    pub params: Vec<(String, String)>,
    pub types: Vec<String>,
}
