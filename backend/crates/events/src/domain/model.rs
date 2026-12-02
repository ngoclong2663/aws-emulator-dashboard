//! Read models serialize as they are (camelCase), matching `web/src/features/events/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bus {
    pub name: String,
    pub arn: String,
    pub description: Option<String>,
    pub rule_count: usize,
    pub has_policy: bool,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub name: String,
    pub bus: String,
    pub arn: String,
    pub description: Option<String>,
    pub state: String,
    pub pattern: Option<String>,
    pub schedule: Option<String>,
    /// The AWS service that made it, such as an archive's.
    pub managed_by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ListedRule {
    #[serde(flatten)]
    pub rule: Rule,
    /// ARNs.
    pub targets: Vec<String>,
}

/// Whether a rule may send to a queue.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    Allowed,
    Refused,
    Missing,
    /// The policy holds something that isn't evaluated here, or can't be read.
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InputKind {
    Event,
    Path,
    Constant,
    Transformer,
}

/// As EventBridge has it. Its input may hold a secret: it is never part of a list or of details.
#[derive(Debug, Clone)]
pub struct RawTarget {
    pub id: String,
    pub arn: String,
    pub role_arn: Option<String>,
    pub input: Option<String>,
    pub input_path: Option<String>,
    /// Paths by name, and the template.
    pub transformer: Option<(Vec<(String, String)>, String)>,
    pub dead_letter_arn: Option<String>,
    pub retry_attempts: Option<i32>,
    pub max_age_seconds: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub id: String,
    pub arn: String,
    pub role_arn: Option<String>,
    pub input: InputKind,
    pub input_path: Option<String>,
    pub dead_letter_arn: Option<String>,
    pub dead_letter_access: Option<Access>,
    pub retry_attempts: Option<i32>,
    pub max_age_seconds: Option<i32>,
    /// None: not a queue of the rule's own account and Region.
    pub access: Option<Access>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleDetails {
    #[serde(flatten)]
    pub rule: Rule,
    pub role_arn: Option<String>,
    pub targets: Vec<Target>,
    /// None: CloudWatch didn't answer.
    pub failed_last_hour: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Input {
    pub input: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub name: String,
    pub state: String,
    pub matches: bool,
    pub failed_last_hour: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct Event {
    pub bus: String,
    pub source: String,
    pub detail_type: String,
    /// A JSON object, as it was written.
    pub detail: String,
}

/// What a queue's or a function's policy says, if it is there and lets the console read it.
#[derive(Debug, Clone, PartialEq)]
pub enum ResourcePolicy {
    Missing,
    Unreadable,
    Text(Option<String>),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Archive {
    pub name: String,
    pub bus: String,
    pub state: String,
    pub pattern: Option<String>,
    pub retention_days: i32,
    pub size_bytes: i64,
    pub event_count: i64,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub name: String,
    pub group: String,
    pub arn: String,
    pub state: String,
    pub expression: String,
    pub timezone: String,
    pub target_arn: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleDetails {
    #[serde(flatten)]
    pub schedule: Schedule,
    pub description: Option<String>,
    pub start_at: Option<String>,
    pub end_at: Option<String>,
    /// None: at the exact time.
    pub flexible_minutes: Option<i32>,
    pub after_completion: String,
    pub role_arn: String,
    pub has_input: bool,
    pub dead_letter_arn: Option<String>,
    pub retry_attempts: Option<i32>,
    pub max_age_seconds: Option<i32>,
    pub modified_at: Option<String>,
    /// It may hold a secret.
    #[serde(skip)]
    pub input: Option<String>,
}
