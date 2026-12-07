//! Read models serialize as they are (camelCase), matching `web/src/features/cloudwatch/types.ts`.

use serde::{Serialize, Serializer};
pub use sns::domain::Subscription;

/// A number as JavaScript writes it in JSON: 1, not 1.0.
pub fn js_number<S: Serializer>(value: &f64, serializer: S) -> Result<S::Ok, S::Error> {
    if value.fract() == 0.0 && value.abs() < 9.0e15 {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

pub fn js_opt_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(n) => js_number(n, serializer),
        None => serializer.serialize_none(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Dimension {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Namespace {
    pub name: String,
    pub metrics: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Metric {
    pub namespace: String,
    pub name: String,
    pub dimensions: Vec<Dimension>,
}

/// `t` is ISO 8601.
#[derive(Debug, Clone, Serialize)]
pub struct Point {
    pub t: String,
    #[serde(serialize_with = "js_number")]
    pub v: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum AlarmState {
    #[serde(rename = "OK")]
    Ok,
    #[serde(rename = "ALARM")]
    Alarm,
    #[serde(rename = "INSUFFICIENT_DATA")]
    InsufficientData,
}

impl AlarmState {
    /// Anything CloudWatch doesn't name is INSUFFICIENT_DATA.
    pub fn parse(text: Option<&str>) -> Self {
        match text {
            Some("OK") => Self::Ok,
            Some("ALARM") => Self::Alarm,
            _ => Self::InsufficientData,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "OK",
            Self::Alarm => "ALARM",
            Self::InsufficientData => "INSUFFICIENT_DATA",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AlarmKind {
    Metric,
    Composite,
}

/// A metric alarm's metric.
#[derive(Debug, Clone, Serialize)]
pub struct AlarmMetric {
    pub namespace: String,
    pub name: String,
    pub dimensions: Vec<Dimension>,
    pub stat: String,
    pub period: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alarm {
    pub name: String,
    pub arn: String,
    pub kind: AlarmKind,
    pub state: AlarmState,
    pub reason: String,
    pub updated_at: Option<String>,
    /// None for a composite alarm or one on metric math.
    pub metric: Option<AlarmMetric>,
    pub comparison: Option<String>,
    #[serde(serialize_with = "js_opt_number")]
    pub threshold: Option<f64>,
    pub evaluation_periods: Option<i32>,
    pub datapoints_to_alarm: Option<i32>,
    pub treat_missing: Option<String>,
    /// A composite alarm's rule.
    pub rule: Option<String>,
    pub actions_enabled: bool,
    pub alarm_actions: Vec<String>,
    pub ok_actions: Vec<String>,
    pub insufficient_actions: Vec<String>,
}

/// An alarm as DescribeAlarms gives it, with its description.
#[derive(Debug, Clone)]
pub struct FoundAlarm {
    pub alarm: Alarm,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct HistoryItem {
    pub at: Option<String>,
    #[serde(rename = "type")]
    pub kind: String,
    pub summary: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ActionKind {
    Sns,
    Autoscaling,
    Ec2,
    Lambda,
    Other,
}

/// Whether an SNS action's topic exists, and who gets its messages.
#[derive(Debug, Clone, Serialize)]
pub struct ActionTopic {
    pub exists: bool,
    pub subscriptions: Vec<Subscription>,
}

/// One action, followed to where it goes.
#[derive(Debug, Clone, Serialize)]
pub struct AlarmAction {
    pub arn: String,
    pub on: AlarmState,
    pub kind: ActionKind,
    pub name: String,
    pub topic: Option<ActionTopic>,
}

/// A datapoint of the evaluation window, and whether it crosses the threshold.
#[derive(Debug, Clone, Serialize)]
pub struct WindowPoint {
    pub t: String,
    #[serde(serialize_with = "js_number")]
    pub v: f64,
    pub breaching: bool,
}

/// A composite alarm's child; no state when it doesn't exist.
#[derive(Debug, Clone, Serialize)]
pub struct Child {
    pub name: String,
    pub state: Option<AlarmState>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlarmDetails {
    #[serde(flatten)]
    pub alarm: Alarm,
    pub description: String,
    pub window: Option<Vec<WindowPoint>>,
    pub children: Vec<Child>,
    pub actions: Vec<AlarmAction>,
    pub history: Vec<HistoryItem>,
    pub explain: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    pub name: String,
    pub size: i64,
    pub modified_at: Option<String>,
}

/// One statistic of one metric, per period.
#[derive(Debug, Clone)]
pub struct MetricQuery {
    pub namespace: String,
    pub name: String,
    pub dimensions: Vec<Dimension>,
    pub stat: String,
    pub period: i32,
}

/// `POST /cloudwatch/metrics/data`.
#[derive(Debug, Clone)]
pub struct MetricDataInput {
    pub metric: MetricQuery,
    pub minutes: i64,
}

/// A test value for a metric of your own.
#[derive(Debug, Clone)]
pub struct Datum {
    pub namespace: String,
    pub name: String,
    pub dimensions: Vec<Dimension>,
    pub value: f64,
    pub unit: Option<String>,
}

/// A metric alarm to create or replace.
#[derive(Debug, Clone)]
pub struct AlarmInput {
    pub name: String,
    /// Empty: none.
    pub description: String,
    pub namespace: String,
    pub metric_name: String,
    pub dimensions: Vec<Dimension>,
    pub stat: String,
    pub period: i32,
    pub comparison: String,
    pub threshold: f64,
    pub evaluation_periods: i32,
    pub datapoints_to_alarm: i32,
    pub treat_missing: String,
    pub alarm_actions: Vec<String>,
    pub ok_actions: Vec<String>,
}

/// What a replaced alarm keeps.
#[derive(Debug, Clone)]
pub struct KeptSettings {
    pub actions_enabled: bool,
    pub insufficient_actions: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct StateChange {
    pub name: String,
    pub state: String,
    pub reason: String,
}
