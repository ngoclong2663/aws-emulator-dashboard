//! Read models serialize as `web/src/features/stepfunctions/types.ts`; records are what the
//! adapter reads from AWS, before the console's rules shape them.

use serde::{Serialize, Serializer};

/// A number as JavaScript writes it in JSON: 1, not 1.0.
fn js_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        None => serializer.serialize_none(),
        Some(v) if v.fract() == 0.0 && v.abs() < 9.0e15 => serializer.serialize_i64(*v as i64),
        Some(v) => serializer.serialize_f64(*v),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct MachineSummary {
    pub arn: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub created: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Catch {
    pub errors: Vec<String>,
    pub next: String,
}

/// One state of the definition, in the order a run meets them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StateInfo {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub depth: i64,
    pub parent: Option<String>,
    pub next: Vec<String>,
    pub end: bool,
    pub unreachable: bool,
    pub resource: Option<String>,
    pub target: Option<String>,
    pub waits_for_token: bool,
    pub retry: Vec<String>,
    pub catches: Vec<Catch>,
    #[serde(serialize_with = "js_number")]
    pub timeout_seconds: Option<f64>,
}

/// Whether the role may do what a task needs, from the IAM policy simulator.
#[derive(Debug, Clone, Serialize)]
pub struct RoleCheck {
    pub action: String,
    pub resource: String,
    pub decision: String,
    pub states: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionSummary {
    pub arn: String,
    pub name: String,
    pub status: String,
    pub start: Option<String>,
    pub stop: Option<String>,
    pub redrive_count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MachineVersion {
    pub arn: String,
    pub version: String,
    pub created: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AliasRoute {
    pub version: String,
    pub weight: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MachineAlias {
    pub name: String,
    pub arn: String,
    pub routes: Vec<AliasRoute>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Logging {
    pub level: String,
    pub include_execution_data: bool,
    pub log_group: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub arn: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub status: String,
    pub created: Option<String>,
    pub description: String,
    pub role_arn: String,
    pub role_name: String,
    pub role_exists: bool,
    pub definition: String,
    pub invalid: Option<String>,
    pub start_at: String,
    #[serde(serialize_with = "js_number")]
    pub timeout_seconds: Option<f64>,
    pub states: Vec<StateInfo>,
    pub role: Vec<RoleCheck>,
    pub logging: Logging,
    pub executions: Vec<ExecutionSummary>,
    pub versions: Vec<MachineVersion>,
    pub aliases: Vec<MachineAlias>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Attempt {
    pub started: Option<String>,
    pub ended: Option<String>,
    pub ok: bool,
    pub error: Option<String>,
    pub cause: Option<String>,
}

/// One state as the execution went through it, from the history.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Step {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub depth: i64,
    pub iteration: Option<i64>,
    pub status: String,
    pub entered: Option<String>,
    pub exited: Option<String>,
    pub ms: Option<i64>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub attempts: Vec<Attempt>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Waiting {
    pub state: String,
    pub tokens: Vec<String>,
    pub since: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Check {
    pub step: String,
    pub result: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Execution {
    pub arn: String,
    pub name: String,
    pub machine_arn: String,
    pub machine_name: String,
    pub status: String,
    pub start: Option<String>,
    pub stop: Option<String>,
    pub ms: Option<i64>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub redrive_count: i64,
    pub redrivable: bool,
    pub steps: Vec<Step>,
    pub events: usize,
    pub waiting: Option<Waiting>,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub log: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StartResult {
    pub arn: String,
    pub sync: bool,
    pub status: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub ms: Option<i64>,
    pub log: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestStateResult {
    pub status: String,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub next_state: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Diagnostic {
    pub severity: String,
    pub code: String,
    pub message: String,
    pub location: String,
}

// ---------------------------------------------------------------- records

/// DescribeStateMachine, as read.
#[derive(Debug, Clone, Default)]
pub struct MachineRecord {
    pub arn: Option<String>,
    pub name: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
    pub created: Option<String>,
    pub description: Option<String>,
    pub role_arn: Option<String>,
    pub definition: Option<String>,
    pub log_level: Option<String>,
    pub include_execution_data: Option<bool>,
    /// The first destination's log group ARN.
    pub log_group_arn: Option<String>,
}

/// DescribeExecution, as read.
#[derive(Debug, Clone, Default)]
pub struct ExecutionRecord {
    pub arn: Option<String>,
    pub name: Option<String>,
    pub machine_arn: Option<String>,
    pub status: Option<String>,
    pub start: Option<String>,
    pub stop: Option<String>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub redrive_count: Option<i64>,
    pub redrive_status: Option<String>,
}

/// StartSyncExecution, as read.
#[derive(Debug, Clone, Default)]
pub struct SyncRecord {
    pub arn: Option<String>,
    pub status: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub start: Option<String>,
    pub stop: Option<String>,
}

/// TestState, as read.
#[derive(Debug, Clone, Default)]
pub struct TestStateRecord {
    pub status: Option<String>,
    pub output: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub next_state: Option<String>,
}

/// The fields of an event's details object the console reads, whatever its name.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct EventDetails {
    pub name: Option<String>,
    pub input: Option<String>,
    pub output: Option<String>,
    pub parameters: Option<String>,
    pub error: Option<String>,
    pub cause: Option<String>,
    pub index: Option<i64>,
}

/// One event of an execution's history.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct HistoryEvent {
    pub id: i64,
    pub previous_id: Option<i64>,
    pub kind: String,
    pub timestamp: Option<String>,
    pub details: EventDetails,
}

/// The logging a state machine is created or updated with.
#[derive(Debug, Clone, PartialEq)]
pub struct LoggingInput {
    pub level: String,
    pub include_execution_data: bool,
    pub log_group_arn: Option<String>,
}

// ---------------------------------------------------------------- inputs

#[derive(Debug, Clone)]
pub struct StartInput {
    pub arn: String,
    pub input: String,
    pub name: Option<String>,
}

#[derive(Debug, Clone)]
pub struct StopInput {
    pub arn: String,
    pub error: String,
    pub cause: String,
}

#[derive(Debug, Clone)]
pub enum TokenInput {
    Success {
        token: String,
        output: String,
    },
    Failure {
        token: String,
        error: String,
        cause: String,
    },
}

#[derive(Debug, Clone)]
pub struct TestStateInput {
    pub state: String,
    pub input: String,
    pub role_arn: String,
}

#[derive(Debug, Clone)]
pub struct MachineInput {
    pub arn: Option<String>,
    pub name: String,
    pub kind: String,
    pub definition: String,
    pub role_arn: String,
    pub log_level: String,
    pub include_execution_data: bool,
    pub log_group: Option<String>,
}
