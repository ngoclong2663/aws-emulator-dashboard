//! What the services answer (records) and what the console's API answers (the types of
//! `web/src/features/cloudtrail/types.ts`, with the same field names and order).

use serde::Serialize;

// ---------- Records: what the ports return ----------

/// One event of `LookupEvents`.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct EventRecord {
    pub event_id: Option<String>,
    pub event_name: Option<String>,
    pub read_only: Option<String>,
    pub access_key_id: Option<String>,
    /// Rounded to milliseconds, as the JavaScript SDK reads it.
    pub event_time_ms: Option<i64>,
    pub event_source: Option<String>,
    pub username: Option<String>,
    /// (ResourceType, ResourceName).
    pub resources: Vec<(Option<String>, Option<String>)>,
    pub cloud_trail_event: Option<String>,
}

/// What `LookupEvents` is asked.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Lookup {
    /// (AttributeKey, AttributeValue).
    pub attribute: Option<(String, String)>,
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
    pub max: i32,
    pub token: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct TrailRecord {
    pub name: Option<String>,
    pub arn: Option<String>,
    pub bucket: Option<String>,
    pub prefix: Option<String>,
    pub home_region: Option<String>,
    pub multi_region: Option<bool>,
    pub validation: Option<bool>,
    pub global_events: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct TrailStatus {
    pub is_logging: Option<bool>,
    pub latest_delivery_ms: Option<i64>,
    pub latest_delivery_error: Option<String>,
    pub latest_delivery_attempt: Option<String>,
    pub start_ms: Option<i64>,
    pub stop_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct BasicSelector {
    pub read_write: Option<String>,
    pub management: Option<bool>,
    /// (Type, Values).
    pub data: Vec<(Option<String>, Vec<String>)>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SelectorsRecord {
    pub basic: Vec<BasicSelector>,
    /// The advanced selectors, as the JSON the console shows; empty when there are none.
    pub advanced: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ObjectRecord {
    pub key: Option<String>,
    pub size: Option<i64>,
    pub modified_ms: Option<i64>,
}

/// What CreateTrail and UpdateTrail are sent.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TrailInput {
    pub name: String,
    pub bucket: String,
    /// None: not sent.
    pub prefix: Option<String>,
    pub multi_region: bool,
    pub validation: bool,
}

// ---------- The API's answers ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Check {
    pub step: String,
    pub result: &'static str,
    pub text: String,
}

/// `check(step, result, text)`.
pub fn check(step: &str, result: &'static str, text: impl Into<String>) -> Check {
    Check {
        step: step.to_owned(),
        result,
        text: text.into(),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EventResource {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub href: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EventSummary {
    pub id: String,
    pub time: Option<String>,
    pub name: String,
    pub source: String,
    pub service: String,
    pub user: String,
    pub user_type: String,
    pub read_only: bool,
    pub category: String,
    pub error: Option<String>,
    pub error_message: Option<String>,
    pub resource: Option<EventResource>,
    pub by_emulator: bool,
    pub internal: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EventPage {
    pub events: Vec<EventSummary>,
    pub next: Option<String>,
    pub scanned: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    #[serde(flatten)]
    pub summary: EventSummary,
    pub region: String,
    pub access_key_id: Option<String>,
    pub principal: Option<String>,
    pub user_agent: Option<String>,
    pub source_ip: Option<String>,
    pub user_href: Option<String>,
    pub request_parameters: Option<String>,
    pub response_elements: Option<String>,
    pub raw: String,
    pub verdict: String,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrailSummary {
    pub name: String,
    pub arn: String,
    pub bucket: String,
    pub prefix: Option<String>,
    pub home_region: String,
    pub multi_region: bool,
    pub logging: bool,
    pub latest_delivery: Option<String>,
    pub latest_delivery_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Selector {
    pub read_write: String,
    pub management: bool,
    pub data_buckets: Vec<String>,
    pub other_data: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FileRecord {
    pub time: Option<String>,
    pub name: String,
    pub service: String,
    pub user: String,
    pub category: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TrailFile {
    pub key: String,
    pub size: i64,
    pub modified: Option<String>,
    pub records: Vec<FileRecord>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Trail {
    #[serde(flatten)]
    pub summary: TrailSummary,
    pub validation: bool,
    pub global_events: bool,
    pub latest_delivery_attempt: Option<String>,
    pub start_time: Option<String>,
    pub stop_time: Option<String>,
    pub selectors: Vec<Selector>,
    pub advanced_selectors: Option<String>,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub bucket_exists: bool,
    pub policy: Option<String>,
    pub needed_policy: String,
    pub policy_ok: bool,
    pub object_count: usize,
    pub files: Vec<TrailFile>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PolicyResult {
    pub bucket: String,
    pub policy: String,
    pub added: usize,
}

// ---------- Requests, checked ----------

#[derive(Debug, Clone, PartialEq, Default)]
pub struct EventsQuery {
    pub name: String,
    pub user: String,
    pub source: String,
    /// "all", "true" or "false".
    pub read_only: String,
    /// "true" or "false".
    pub errors: String,
    pub start: String,
    pub end: String,
    pub next: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrailBody {
    pub name: String,
    pub bucket: String,
    pub prefix: String,
    pub multi_region: bool,
    pub validation: bool,
    pub logging: bool,
    pub update: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SelectorsBody {
    pub name: String,
    pub read_write: String,
    pub management: bool,
    pub data_buckets: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BucketPolicyBody {
    pub bucket: String,
    pub service: crate::domain::policy::Deliverer,
    pub prefix: String,
}
