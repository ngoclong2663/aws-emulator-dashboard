//! What AWS Backup and the services it protects answer (records), and what the console's API
//! answers (the types of `web/src/features/backup/types.ts`, with the same field names).

use serde::Serialize;
use serde_json::{Map, Value};

pub use cloudtrail::domain::{Check, check};

// ---------- Records ----------

#[derive(Debug, Clone, Default, PartialEq)]
pub struct VaultRecord {
    pub name: Option<String>,
    pub arn: Option<String>,
    pub created_ms: Option<i64>,
    pub recovery_points: i64,
    pub encryption_key: Option<String>,
    pub locked: Option<bool>,
    pub min_days: Option<i64>,
    pub max_days: Option<i64>,
    pub lock_date_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PointRecord {
    pub arn: Option<String>,
    pub vault: Option<String>,
    pub resource_arn: Option<String>,
    pub resource_type: Option<String>,
    pub resource_name: Option<String>,
    pub status: Option<String>,
    pub created_ms: Option<i64>,
    pub completed_ms: Option<i64>,
    pub bytes: Option<i64>,
    pub cold_days: Option<i64>,
    pub delete_days: Option<i64>,
}

/// A backup, restore or copy job, with the fields each kind has: a restore's `resource_arn` is
/// its source resource; a copy's `vault_arn` is its source vault and `recovery_point_arn` the
/// copy's (or the source's).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct JobRecord {
    pub id: Option<String>,
    pub state: Option<String>,
    pub message: Option<String>,
    pub resource_arn: Option<String>,
    pub resource_type: Option<String>,
    pub resource_name: Option<String>,
    pub vault_name: Option<String>,
    pub vault_arn: Option<String>,
    pub target_vault_arn: Option<String>,
    pub recovery_point_arn: Option<String>,
    pub role_arn: Option<String>,
    pub created_ms: Option<i64>,
    pub completed_ms: Option<i64>,
    pub bytes: Option<i64>,
    pub created_resource_arn: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlanListRecord {
    pub id: Option<String>,
    pub arn: Option<String>,
    pub name: Option<String>,
    pub version: Option<String>,
    pub created_ms: Option<i64>,
    pub last_run_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RuleRecord {
    pub name: String,
    pub vault: String,
    pub schedule: Option<String>,
    pub start_window: Option<i64>,
    pub completion_window: Option<i64>,
    pub cold_days: Option<i64>,
    pub delete_days: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlanRecord {
    pub arn: Option<String>,
    /// None when GetBackupPlan answers without a plan.
    pub name: Option<String>,
    pub version: Option<String>,
    pub created_ms: Option<i64>,
    pub last_run_ms: Option<i64>,
    pub rules: Vec<RuleRecord>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SelectionListRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub role_arn: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SelectionRecord {
    pub resources: Vec<String>,
    /// (condition key, condition value)
    pub tags: Vec<(String, String)>,
}

/// CreateBackupPlan or UpdateBackupPlan: one rule.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlanInput {
    pub name: String,
    pub rule_name: String,
    pub vault: String,
    pub schedule: Option<String>,
    pub start_window: i64,
    pub completion_window: i64,
    /// (MoveToColdStorageAfterDays, DeleteAfterDays), when either is set.
    pub lifecycle: Option<(Option<i64>, Option<i64>)>,
}

/// CreateBackupSelection.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SelectionInput {
    pub plan_id: String,
    pub name: String,
    pub role_arn: String,
    pub resources: Option<Vec<String>>,
    /// (key, value) of a STRINGEQUALS condition.
    pub tag: Option<(String, String)>,
}

// ---------- Requests ----------

#[derive(Debug, Clone, PartialEq)]
pub struct LockBody {
    pub name: String,
    pub remove: bool,
    pub min_days: i64,
    pub max_days: i64,
    pub changeable_days: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PlanBody {
    pub id: String,
    pub name: String,
    pub rule_name: String,
    pub vault: String,
    pub schedule: String,
    pub start_window_minutes: i64,
    pub completion_window_minutes: i64,
    pub cold_after_days: i64,
    pub delete_after_days: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SelectionBody {
    pub plan_id: String,
    pub name: String,
    pub role_arn: String,
    pub tag_key: String,
    pub tag_value: String,
    pub resources: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BackupJobBody {
    pub vault: String,
    pub resource_arn: String,
    pub role_arn: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RestoreBody {
    pub recovery_point_arn: String,
    pub role_arn: String,
    pub table_name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CopyBody {
    pub recovery_point_arn: String,
    pub source_vault: String,
    pub target_vault: String,
    pub role_arn: String,
}

// ---------- The API's answers ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Resource {
    pub arn: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    /// In the order the service listed them (the last of a repeated key wins).
    pub tags: Map<String, Value>,
    pub restorable: bool,
}

impl Resource {
    pub fn tag(&self, key: &str) -> Option<&str> {
        self.tags.get(key).and_then(Value::as_str)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VaultLock {
    pub min_days: Option<i64>,
    pub max_days: Option<i64>,
    pub lock_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Vault {
    pub name: String,
    pub arn: String,
    pub created: Option<String>,
    pub recovery_points: i64,
    pub encryption_key: Option<String>,
    pub locked: bool,
    pub lock: Option<VaultLock>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryPoint {
    pub arn: String,
    pub vault: String,
    pub resource_arn: String,
    pub resource_type: String,
    pub resource_name: String,
    pub status: String,
    pub created: Option<String>,
    pub completed: Option<String>,
    pub bytes: i64,
    pub cold_after_days: Option<i64>,
    pub delete_after_days: Option<i64>,
    pub restorable: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct VaultDetail {
    #[serde(flatten)]
    pub vault: Vault,
    pub points: Vec<RecoveryPoint>,
    pub policy: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub name: String,
    pub vault: String,
    pub schedule: Option<String>,
    pub start_window_minutes: Option<i64>,
    pub completion_window_minutes: Option<i64>,
    pub cold_after_days: Option<i64>,
    pub delete_after_days: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanSummary {
    pub id: String,
    pub arn: String,
    pub name: String,
    pub version: String,
    pub created: Option<String>,
    pub last_run: Option<String>,
    pub rule_count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TagCondition {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    pub id: String,
    pub name: String,
    pub role_arn: String,
    pub resources: Vec<String>,
    pub tags: Vec<TagCondition>,
    pub matches: Vec<Resource>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub id: String,
    pub arn: String,
    pub name: String,
    pub version: String,
    pub created: Option<String>,
    pub last_run: Option<String>,
    pub rules: Vec<Rule>,
    pub selections: Vec<Selection>,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobSummary {
    pub kind: &'static str,
    pub id: String,
    pub state: String,
    pub message: Option<String>,
    pub resource_arn: Option<String>,
    pub resource_type: Option<String>,
    pub resource_name: Option<String>,
    pub vault: Option<String>,
    pub target_vault: Option<String>,
    pub recovery_point_arn: Option<String>,
    pub role_arn: Option<String>,
    pub created: Option<String>,
    pub completed: Option<String>,
    pub bytes: i64,
    pub created_resource_arn: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Job {
    #[serde(flatten)]
    pub summary: JobSummary,
    pub verdict: String,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StartedJob {
    pub id: String,
    pub kind: &'static str,
}
