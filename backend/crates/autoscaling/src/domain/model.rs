//! Read models serialize as they are (camelCase), matching `web/src/features/autoscaling/types.ts`;
//! inputs are what the checked requests carry.

use cloudwatch::domain::{AlarmState, js_number, js_opt_number};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
    pub propagate: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupInstance {
    pub id: String,
    pub zone: String,
    /// Pending, Pending:Wait, InService, Standby, Terminating:Wait, Warmed:Stopped…
    pub lifecycle: String,
    pub health: String,
    #[serde(rename = "type")]
    pub kind: Option<String>,
    pub template_version: Option<String>,
    pub protected_from_scale_in: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TemplateRef {
    pub id: String,
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub name: String,
    pub arn: String,
    pub min: i32,
    pub desired: i32,
    pub max: i32,
    pub instances: Vec<GroupInstance>,
    pub health_check_type: String,
    pub health_check_grace: i32,
    pub default_cooldown: i32,
    pub template: Option<TemplateRef>,
    pub zones: Vec<String>,
    pub subnet_ids: Vec<String>,
    pub target_group_arns: Vec<String>,
    pub suspended: Vec<String>,
    pub metrics_enabled: bool,
    pub status: Option<String>,
    pub created_at: Option<String>,
    pub tags: Vec<Tag>,
}

/// An alarm that runs a policy, read from its actions.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyAlarm {
    pub name: String,
    pub state: AlarmState,
    /// The state that runs the policy.
    pub on: AlarmState,
    pub condition: String,
    #[serde(serialize_with = "js_opt_number")]
    pub threshold: Option<f64>,
    pub updated_at: Option<String>,
    pub actions_enabled: bool,
    /// Whether CloudWatch holds the alarm's metric with its dimensions; None when not checked.
    pub has_data: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Step {
    #[serde(serialize_with = "js_opt_number")]
    pub lower: Option<f64>,
    #[serde(serialize_with = "js_opt_number")]
    pub upper: Option<f64>,
    pub adjustment: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MetricDimension {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CustomMetric {
    pub namespace: String,
    pub name: String,
    pub stat: String,
    pub dimensions: Vec<MetricDimension>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetTracking {
    #[serde(serialize_with = "js_number")]
    pub value: f64,
    pub predefined: Option<String>,
    /// One metric; None for a predefined metric or metric math.
    pub custom: Option<CustomMetric>,
    pub math: bool,
    pub disable_scale_in: bool,
}

/// A policy as DescribePolicies gives it, before its alarms are found.
#[derive(Debug, Clone)]
pub struct PolicyRecord {
    pub name: String,
    pub arn: String,
    pub kind: String,
    pub adjustment_type: Option<String>,
    pub scaling_adjustment: Option<i32>,
    pub min_adjustment_magnitude: Option<i32>,
    pub cooldown: Option<i32>,
    pub warmup: Option<i32>,
    pub steps: Vec<Step>,
    pub target: Option<TargetTracking>,
    pub enabled: bool,
    /// The alarms DescribePolicies names (only target tracking's, in the emulator).
    pub alarm_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Policy {
    pub name: String,
    pub arn: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub adjustment_type: Option<String>,
    pub scaling_adjustment: Option<i32>,
    pub min_adjustment_magnitude: Option<i32>,
    pub cooldown: Option<i32>,
    pub warmup: Option<i32>,
    pub steps: Vec<Step>,
    pub target: Option<TargetTracking>,
    pub enabled: bool,
    pub alarms: Vec<PolicyAlarm>,
    pub explain: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledAction {
    pub name: String,
    pub arn: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub recurrence: Option<String>,
    pub time_zone: Option<String>,
    pub min: Option<i32>,
    pub max: Option<i32>,
    pub desired: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hook {
    pub name: String,
    pub transition: String,
    pub heartbeat_timeout: i32,
    pub global_timeout: i32,
    pub default_result: String,
    pub notification_target: Option<String>,
    pub role_arn: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarmPool {
    pub state: String,
    pub min: i32,
    pub max_prepared: Option<i32>,
    pub instances: Vec<GroupInstance>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Refresh {
    pub id: String,
    pub status: String,
    pub percent: i32,
    pub to_update: i32,
    pub reason: Option<String>,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub min_healthy: Option<i32>,
    pub warmup: Option<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TriggerKind {
    Alarm,
    Policy,
    Schedule,
    User,
    Health,
    Standby,
    Refresh,
    Create,
    Other,
}

/// What started an activity, read from its cause.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Trigger {
    pub kind: TriggerKind,
    pub alarm: Option<String>,
    pub policy: Option<String>,
    pub schedule: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
}

/// An activity as DescribeScalingActivities gives it.
#[derive(Debug, Clone)]
pub struct ActivityRecord {
    pub id: String,
    pub status: String,
    pub description: String,
    pub cause: String,
    pub message: Option<String>,
    pub progress: Option<i32>,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub id: String,
    pub status: String,
    pub description: String,
    /// White space collapsed.
    pub cause: String,
    pub message: Option<String>,
    pub progress: Option<i32>,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub trigger: Trigger,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupDetails {
    #[serde(flatten)]
    pub group: Group,
    /// The VPC of its subnets; None when they no longer exist.
    pub vpc_id: Option<String>,
    pub policies: Vec<Policy>,
    pub scheduled: Vec<ScheduledAction>,
    pub hooks: Vec<Hook>,
    pub warm_pool: Option<WarmPool>,
    pub refreshes: Vec<Refresh>,
    pub activities: Vec<Activity>,
    /// Why the group has its capacity, and what holds it.
    pub explain: Vec<String>,
}

// --- Inputs

/// `create`: refuse an existing name instead of changing that group.
#[derive(Debug, Clone)]
pub struct GroupInput {
    pub create: bool,
    pub name: String,
    pub template_id: String,
    pub template_version: String,
    pub subnet_ids: Vec<String>,
    pub min: i32,
    pub max: i32,
    pub desired: i32,
    pub health_check_type: String,
    pub health_check_grace: i32,
    pub target_group_arns: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ExecuteInput {
    pub group: String,
    pub policy: String,
    pub honor_cooldown: bool,
    pub metric_value: Option<f64>,
    pub breach_threshold: Option<f64>,
}

#[derive(Debug, Clone)]
pub enum PolicyKind {
    TargetTracking {
        target_value: f64,
        predefined: Option<String>,
        custom: Option<CustomMetric>,
        disable_scale_in: bool,
        warmup: Option<i32>,
    },
    Step {
        adjustment_type: String,
        steps: Vec<Step>,
        min_adjustment_magnitude: Option<i32>,
        warmup: Option<i32>,
    },
    Simple {
        adjustment_type: String,
        scaling_adjustment: i32,
        min_adjustment_magnitude: Option<i32>,
        cooldown: Option<i32>,
    },
}

#[derive(Debug, Clone)]
pub struct PolicyInput {
    pub group: String,
    pub name: String,
    pub kind: PolicyKind,
}

#[derive(Debug, Clone)]
pub struct ScheduledInput {
    pub group: String,
    pub name: String,
    /// Milliseconds since the epoch.
    pub start_time: Option<i64>,
    pub end_time: Option<i64>,
    pub recurrence: Option<String>,
    pub time_zone: Option<String>,
    pub min: Option<i32>,
    pub max: Option<i32>,
    pub desired: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct HookInput {
    pub group: String,
    pub name: String,
    pub transition: String,
    pub heartbeat_timeout: i32,
    pub default_result: String,
}

#[derive(Debug, Clone)]
pub struct CompleteHookInput {
    pub group: String,
    pub hook: String,
    pub instance_id: String,
    pub result: String,
}

#[derive(Debug, Clone)]
pub struct StandbyInput {
    pub group: String,
    pub instance_ids: Vec<String>,
    pub enter: bool,
    pub decrement: bool,
}

#[derive(Debug, Clone)]
pub struct RefreshInput {
    pub name: String,
    pub min_healthy_percentage: i32,
    pub warmup: Option<i32>,
}
