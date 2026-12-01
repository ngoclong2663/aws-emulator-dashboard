//! Read models serialize as they are (camelCase), matching `web/src/features/rds/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pair {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub engine: String,
    pub engine_version: String,
    pub status: String,
    pub instance_class: String,
    pub cluster_id: Option<String>,
    /// Without a subnet group: the default VPC. A fresh emulator names one that doesn't exist
    /// (measured).
    pub vpc_id: Option<String>,
    pub availability_zone: Option<String>,
    pub multi_az: bool,
    /// Inside the emulator's container.
    pub port: Option<i32>,
    pub storage: i32,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Member {
    pub id: String,
    pub writer: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cluster {
    pub id: String,
    pub engine: String,
    pub engine_version: String,
    pub status: String,
    pub vpc_id: Option<String>,
    pub port: Option<i32>,
    pub members: Vec<Member>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Event {
    pub at: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFile {
    pub name: String,
    pub size: i64,
    pub written_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppliedGroup {
    pub name: String,
    pub status: String,
}

/// Everything AWS says about an instance in one call.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceInfo {
    #[serde(flatten)]
    pub instance: Instance,
    pub subnet_group: Option<String>,
    pub subnet_ids: Vec<String>,
    pub security_group_ids: Vec<String>,
    pub arn: String,
    pub database_name: Option<String>,
    pub username: String,
    /// The managed password's secret in Secrets Manager.
    pub secret_arn: Option<String>,
    pub storage_type: String,
    pub encrypted: bool,
    pub publicly_accessible: bool,
    pub deletion_protection: bool,
    pub backup_days: i32,
    pub backup_window: String,
    pub maintenance_window: String,
    pub parameter_groups: Vec<AppliedGroup>,
    /// What changes in the next maintenance window.
    pub pending: Vec<Pair>,
    pub replica_of: Option<String>,
    pub replicas: Vec<String>,
    pub tags: Vec<Pair>,
}

#[derive(Debug, Clone, Serialize)]
pub struct InstanceDetails {
    #[serde(flatten)]
    pub info: InstanceInfo,
    pub events: Vec<Event>,
    pub logs: Vec<LogFile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterInfo {
    #[serde(flatten)]
    pub cluster: Cluster,
    pub subnet_group: Option<String>,
    pub subnet_ids: Vec<String>,
    pub security_group_ids: Vec<String>,
    pub arn: String,
    pub database_name: Option<String>,
    pub username: String,
    pub secret_arn: Option<String>,
    pub encrypted: bool,
    pub deletion_protection: bool,
    /// The Data API.
    pub http_endpoint: bool,
    pub backup_days: i32,
    pub parameter_group: Option<String>,
    pub tags: Vec<Pair>,
}

impl ClusterInfo {
    /// A cluster only has its subnet group's name.
    pub fn place(&mut self, groups: &[SubnetGroup]) {
        let group = groups
            .iter()
            .find(|g| Some(&g.name) == self.subnet_group.as_ref());
        self.cluster.vpc_id = group.and_then(|g| g.vpc_id.clone());
        self.subnet_ids = group
            .map(|g| g.subnets.iter().map(|s| s.id.clone()).collect())
            .unwrap_or_default();
        self.subnet_ids.sort();
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ClusterDetails {
    #[serde(flatten)]
    pub info: ClusterInfo,
    pub events: Vec<Event>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Databases {
    pub instances: Vec<Instance>,
    pub clusters: Vec<Cluster>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Instance,
    Cluster,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub id: String,
    pub kind: Kind,
    pub source_id: String,
    #[serde(rename = "type")]
    pub snapshot_type: String,
    pub status: String,
    pub engine: String,
    pub engine_version: String,
    pub storage: i32,
    pub encrypted: bool,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Subnet {
    pub id: String,
    pub zone: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubnetGroup {
    pub name: String,
    pub description: String,
    pub status: String,
    pub vpc_id: Option<String>,
    pub subnets: Vec<Subnet>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ParameterGroup {
    pub name: String,
    pub family: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Parameter {
    pub name: String,
    pub value: Option<String>,
    pub source: String,
    pub apply_type: String,
    pub modifiable: bool,
    pub description: Option<String>,
}

/// What can be ordered: versions newest first, and the classes of one version.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub versions: Vec<String>,
    pub default_version: String,
    pub version: String,
    pub classes: Vec<String>,
}

/// Never a password: Secrets Manager makes and keeps it.
#[derive(Debug, Clone, Default)]
pub struct NewInstance {
    pub id: String,
    pub engine: String,
    pub engine_version: String,
    pub instance_class: String,
    pub storage: f64,
    pub storage_type: String,
    pub username: String,
    /// Empty: none.
    pub database_name: String,
    /// Empty: the default VPC's.
    pub subnet_group: String,
    /// Empty: the VPC's default group.
    pub security_group_ids: Vec<String>,
    pub multi_az: bool,
    pub backup_days: f64,
    pub deletion_protection: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Changes {
    pub instance_class: Option<String>,
    pub storage: Option<f64>,
    pub deletion_protection: Option<bool>,
    /// Class and storage only: otherwise they wait for the maintenance window.
    pub apply_now: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Action {
    Start,
    Stop,
    Reboot,
}

#[derive(Debug, Clone, Default)]
pub struct Restore {
    pub snapshot_id: String,
    pub id: String,
    pub instance_class: String,
    pub subnet_group: String,
    pub security_group_ids: Vec<String>,
    pub deletion_protection: bool,
}

/// Which group a name belongs to, and whether it is the VPC's default one.
#[derive(Debug, Clone)]
pub struct SecurityGroup {
    pub id: String,
    pub is_default: bool,
}
