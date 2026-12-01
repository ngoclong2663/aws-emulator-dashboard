//! Read models serialize as they are (camelCase), matching
//! `web/src/features/elasticache/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pair {
    pub key: String,
    pub value: String,
}

/// A replication group, a cluster of its own, or a serverless cache.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Cluster,
    Group,
    Serverless,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cache {
    pub id: String,
    pub kind: Kind,
    pub engine: String,
    pub engine_version: String,
    pub status: String,
    pub node_type: Option<String>,
    pub shard_count: usize,
    pub node_count: usize,
    pub cluster_mode: bool,
    pub vpc_id: Option<String>,
    pub created_at: Option<String>,
}

/// Inside the emulator's container.
#[derive(Debug, Clone, Serialize)]
pub struct Endpoint {
    pub address: String,
    pub port: i32,
    pub served: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Node {
    pub id: String,
    /// AWS names none with cluster mode.
    pub role: Option<String>,
    pub zone: Option<String>,
    pub status: String,
    pub endpoint: Option<Endpoint>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Shard {
    pub id: String,
    pub slots: Option<String>,
    pub status: String,
    pub nodes: Vec<Node>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Event {
    pub at: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppliedGroup {
    pub name: String,
    pub status: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Auth {
    None,
    Token,
    /// By the users of its user groups.
    Users,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheDetails {
    #[serde(flatten)]
    pub cache: Cache,
    pub description: Option<String>,
    pub arn: String,
    pub group_id: Option<String>,
    pub subnet_group: Option<String>,
    pub subnet_ids: Vec<String>,
    pub security_group_ids: Vec<String>,
    /// None: nothing answers anyway.
    pub access: Option<bool>,
    pub primary: Option<Endpoint>,
    pub reader: Option<Endpoint>,
    pub configuration: Option<Endpoint>,
    pub shards: Vec<Shard>,
    pub tls: bool,
    pub auth: Auth,
    pub user_group_ids: Vec<String>,
    pub encrypted: bool,
    pub automatic_failover: bool,
    pub multi_az: bool,
    pub backup_days: i32,
    pub backup_window: Option<String>,
    pub maintenance_window: Option<String>,
    pub parameter_group: Option<AppliedGroup>,
    pub pending: Vec<Pair>,
    pub tags: Vec<Pair>,
    pub events: Vec<Event>,
}

impl CacheDetails {
    /// Whether anything behind it can answer.
    pub fn is_served(&self) -> bool {
        let nodes = self.shards.iter().flat_map(|s| &s.nodes);
        nodes
            .filter_map(|n| n.endpoint.as_ref())
            .chain(self.primary.as_ref())
            .any(|e| e.served)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub name: String,
    pub kind: Kind,
    pub source_id: String,
    #[serde(rename = "type")]
    pub snapshot_type: String,
    pub status: String,
    pub engine: String,
    pub engine_version: String,
    pub node_type: Option<String>,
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
    pub change_type: String,
    pub modifiable: bool,
    pub description: Option<String>,
}

/// Never a password: AWS returns none.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub id: String,
    pub name: String,
    pub engine: String,
    pub status: String,
    pub access: String,
    pub authentication: String,
    pub password_count: i32,
    pub group_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserGroup {
    pub id: String,
    pub engine: String,
    pub status: String,
    pub user_ids: Vec<String>,
    pub replication_group_ids: Vec<String>,
    pub serverless_cache_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Users {
    pub users: Vec<User>,
    pub groups: Vec<UserGroup>,
}
