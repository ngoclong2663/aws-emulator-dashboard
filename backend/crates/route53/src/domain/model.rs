//! Read models serialize as they are (camelCase), matching `web/src/features/route53/types.ts`.

use serde::{Serialize, Serializer};

/// A number as JavaScript writes it: 1, not 1.0.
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
pub struct Zone {
    /// Without "/hostedzone/".
    pub id: String,
    /// With its trailing dot removed.
    pub name: String,
    pub private: bool,
    pub record_count: i64,
    pub comment: String,
}

/// A hosted zone as Route 53 sends it.
#[derive(Debug, Clone, Default)]
pub struct RawZone {
    pub id: String,
    pub name: String,
    pub private: bool,
    pub record_count: i64,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Vpc {
    pub region: String,
    pub id: String,
}

/// GetHostedZone's answer.
#[derive(Debug, Clone, Default)]
pub struct ZoneInfo {
    pub zone: RawZone,
    pub name_servers: Vec<String>,
    pub vpcs: Vec<(String, String)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Policy {
    Simple,
    Weighted,
    Failover,
    Latency,
    Geolocation,
    Geoproximity,
    Multivalue,
    Ip,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alias {
    pub dns_name: String,
    pub zone_id: String,
    pub evaluate_health: bool,
}

/// What an alias points at, when the console knows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasTarget {
    /// "distribution", "load-balancer" or "record".
    pub kind: &'static str,
    pub label: String,
    pub dns_name: String,
    pub zone_id: String,
    pub href: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    /// With its trailing dot removed, lowercase.
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub ttl: Option<i64>,
    pub values: Vec<String>,
    pub alias: Option<Alias>,
    /// The alias's target, matched by DNS name.
    pub target: Option<AliasTarget>,
    pub set_id: Option<String>,
    pub policy: Policy,
    pub weight: Option<i64>,
    pub region: Option<String>,
    pub failover: Option<String>,
    /// Geolocation: a country ("DE"), a US state ("US-CA"), a continent ("continent EU") or the
    /// default ("*").
    pub location: Option<String>,
    pub health_check_id: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RawAlias {
    pub dns_name: String,
    pub zone_id: String,
    pub evaluate_health: bool,
}

#[derive(Debug, Clone, Default)]
pub struct RawGeo {
    pub continent: Option<String>,
    pub country: Option<String>,
    pub subdivision: Option<String>,
}

/// A resource record set as Route 53 sends it.
#[derive(Debug, Clone, Default)]
pub struct RawRecord {
    pub name: String,
    pub kind: String,
    pub ttl: Option<i64>,
    pub values: Vec<String>,
    pub alias: Option<RawAlias>,
    pub set_id: Option<String>,
    pub weight: Option<i64>,
    pub failover: Option<String>,
    pub region: Option<String>,
    pub geo: Option<RawGeo>,
    /// Some when the record has a geoproximity location: its Region, if any.
    pub geoproximity: Option<Option<String>>,
    pub multivalue: bool,
    pub cidr: bool,
    pub health_check_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneDetails {
    #[serde(flatten)]
    pub zone: Zone,
    pub name_servers: Vec<String>,
    pub vpcs: Vec<Vpc>,
    pub records: Vec<Record>,
    /// What a new alias record can point at: distributions, load balancers and this zone's records.
    pub alias_targets: Vec<AliasTarget>,
    pub tags: Vec<Tag>,
}

/// A distribution an alias can name.
#[derive(Debug, Clone, Default)]
pub struct RawDistribution {
    pub id: String,
    pub domain: String,
}

/// A load balancer an alias can name.
#[derive(Debug, Clone, Default)]
pub struct RawBalancer {
    pub name: String,
    pub dns_name: String,
    pub zone_id: String,
    pub arn: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Healthy,
    Unhealthy,
    Unknown,
}

/// A health check as Route 53 sends it.
#[derive(Debug, Clone, Default)]
pub struct RawHealthCheck {
    pub id: String,
    pub kind: String,
    pub ip: Option<String>,
    pub domain: Option<String>,
    pub port: Option<i32>,
    pub path: Option<String>,
    pub interval: Option<i32>,
    pub failure_threshold: Option<i32>,
    pub children: Vec<String>,
    pub health_threshold: Option<i32>,
    pub inverted: Option<bool>,
    pub disabled: Option<bool>,
    pub alarm: Option<String>,
}

/// One checker's last report, as Route 53 sends it.
#[derive(Debug, Clone, Default)]
pub struct RawObservation {
    pub region: Option<String>,
    pub ip: Option<String>,
    pub status: Option<String>,
    pub checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheck {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    /// "HTTPS 127.0.0.1:443/index.html", "TCP example.com:25", "2 of 3 checks healthy"…
    pub target: String,
    pub status: HealthStatus,
    pub report: Option<String>,
    pub checkers: usize,
    pub healthy_checkers: usize,
    pub inverted: bool,
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub region: String,
    pub ip: String,
    pub status: String,
    pub checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheckUser {
    pub zone_id: String,
    pub zone_name: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub set_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheckDetails {
    #[serde(flatten)]
    pub check: HealthCheck,
    pub interval: Option<i32>,
    pub failure_threshold: Option<i32>,
    pub children: Vec<String>,
    pub health_threshold: Option<i32>,
    pub observations: Vec<Observation>,
    /// The latest `HealthCheckStatus` of the last hour: 1 healthy, 0 not.
    #[serde(serialize_with = "js_number")]
    pub metric: Option<f64>,
    pub used_by: Vec<HealthCheckUser>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerRecord {
    pub set_id: Option<String>,
    pub values: Vec<String>,
    /// Weighted: the share of answers, 0 to 1.
    #[serde(serialize_with = "js_number")]
    pub share: Option<f64>,
    pub healthy: Option<bool>,
    pub health_check_id: Option<String>,
    pub chosen: bool,
    pub note: Option<String>,
}

/// What AWS would answer, worked out from its documented rules.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AwsAnswer {
    pub code: String,
    pub values: Vec<String>,
    /// A routing policy, "cname" or "none".
    pub policy: String,
    pub reason: String,
    pub records: Vec<AnswerRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmulatorAnswer {
    pub code: String,
    pub values: Vec<String>,
    pub name_server: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TestResult {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub emulator: EmulatorAnswer,
    pub aws: AwsAnswer,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChangeStatus {
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreatedId {
    pub id: String,
}

// --- Inputs, as the request checks leave them.

#[derive(Debug, Clone, Default)]
pub struct AliasInput {
    pub dns_name: String,
    pub zone_id: String,
    pub evaluate_health: bool,
}

/// A record to put or remove; `policy` is one of the POLICIES.
#[derive(Debug, Clone, Default)]
pub struct RecordInput {
    pub name: String,
    pub kind: String,
    pub ttl: Option<i64>,
    pub values: Vec<String>,
    pub alias: Option<AliasInput>,
    pub policy: String,
    pub set_id: Option<String>,
    pub weight: Option<i64>,
    pub region: Option<String>,
    pub failover: Option<String>,
    pub location: Option<String>,
    pub health_check_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ChangeInput {
    pub zone_id: String,
    pub remove: Option<RecordInput>,
    pub put: Option<RecordInput>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChangeAction {
    Delete,
    Upsert,
}

#[derive(Debug, Clone)]
pub struct Change {
    pub action: ChangeAction,
    pub record: RecordInput,
}

#[derive(Debug, Clone)]
pub struct TestInput {
    pub zone_id: String,
    pub name: String,
    pub kind: String,
    pub country: Option<String>,
    pub region: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct HealthCheckInput {
    pub name: Option<String>,
    pub kind: String,
    pub ip: Option<String>,
    pub domain: Option<String>,
    pub port: Option<i64>,
    pub path: Option<String>,
    pub interval: i64,
    pub failure_threshold: i64,
    pub children: Vec<String>,
    pub health_threshold: Option<i64>,
    pub inverted: bool,
}

/// The configuration CreateHealthCheck gets.
#[derive(Debug, Clone, Default)]
pub struct NewHealthCheck {
    pub kind: String,
    pub ip: Option<String>,
    pub domain: Option<String>,
    pub port: Option<i32>,
    pub path: Option<String>,
    pub interval: Option<i32>,
    pub failure_threshold: Option<i32>,
    pub children: Vec<String>,
    pub health_threshold: Option<i32>,
    pub inverted: bool,
}

/// Where the viewer is, for geolocation and latency.
#[derive(Debug, Clone, Default)]
pub struct Viewer {
    pub country: Option<String>,
    pub region: Option<String>,
}
