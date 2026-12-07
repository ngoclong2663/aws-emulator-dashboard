//! Read models serialize as they are (camelCase), matching `web/src/features/cloudwatch/types.ts`.

use serde::{Serialize, Serializer};

/// A number as JavaScript writes it in JSON: 1, not 1.0.
pub fn js_opt_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(n) if n.fract() == 0.0 && n.abs() < 9.0e15 => serializer.serialize_i64(*n as i64),
        Some(n) => serializer.serialize_f64(*n),
        None => serializer.serialize_none(),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogGroup {
    pub name: String,
    pub arn: String,
    /// None: kept forever.
    pub retention_days: Option<i32>,
    pub stored_bytes: i64,
    pub created_at: Option<String>,
    pub kms_key_id: Option<String>,
    pub metric_filters: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricFilter {
    pub name: String,
    pub pattern: String,
    pub namespace: String,
    pub metric_name: String,
    pub value: String,
    #[serde(serialize_with = "js_opt_number")]
    pub default_value: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SubscriptionFilter {
    pub name: String,
    pub pattern: String,
    pub destination: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogStream {
    pub name: String,
    pub first_event_at: Option<String>,
    pub last_event_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogGroupDetails {
    #[serde(flatten)]
    pub group: LogGroup,
    pub metric_filter_list: Vec<MetricFilter>,
    pub subscription_filters: Vec<SubscriptionFilter>,
    /// The 50 streams with the latest events.
    pub streams: Vec<LogStream>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LogEvent {
    pub t: String,
    pub message: String,
    pub stream: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Found {
    pub events: Vec<LogEvent>,
    pub matched: usize,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsResult {
    pub query_id: String,
    pub status: String,
    pub fields: Vec<String>,
    pub rows: Vec<Vec<String>>,
    #[serde(serialize_with = "js_opt_number")]
    pub matched: Option<f64>,
    #[serde(serialize_with = "js_opt_number")]
    pub scanned: Option<f64>,
}

/// One page of FilterLogEvents.
#[derive(Debug, Clone, Default)]
pub struct EventPage {
    pub events: Vec<LogEvent>,
    pub next_token: Option<String>,
}

/// One field of an Insights result row.
#[derive(Debug, Clone)]
pub struct ResultField {
    pub field: Option<String>,
    pub value: Option<String>,
}

/// GetQueryResults' answer.
#[derive(Debug, Clone)]
pub struct QueryResults {
    pub status: String,
    pub results: Vec<Vec<ResultField>>,
    pub matched: Option<f64>,
    pub scanned: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct SearchInput {
    pub group: String,
    /// Empty: every line.
    pub pattern: String,
    pub minutes: i64,
}

#[derive(Debug, Clone)]
pub struct InsightsInput {
    pub groups: Vec<String>,
    pub query: String,
    pub minutes: i64,
}

#[derive(Debug, Clone)]
pub struct MetricFilterInput {
    pub group: String,
    pub name: String,
    pub pattern: String,
    pub namespace: String,
    pub metric_name: String,
    pub value: String,
    pub default_value: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct RetentionInput {
    pub group: String,
    /// None: keep forever.
    pub days: Option<i32>,
}
