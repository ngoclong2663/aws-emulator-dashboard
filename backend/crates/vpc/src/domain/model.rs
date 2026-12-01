//! Read models serialize as they are (camelCase), matching `web/src/features/vpc/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vpc {
    pub id: String,
    pub name: Option<String>,
    pub cidrs: Vec<String>,
    pub is_default: bool,
    pub state: String,
    pub dns_support: bool,
    pub dns_hostnames: bool,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VpcSummary {
    pub id: String,
    pub name: Option<String>,
    pub cidrs: Vec<String>,
    pub is_default: bool,
    pub state: String,
    pub subnet_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SubnetKind {
    Public,
    Private,
    Isolated,
}

/// A subnet as EC2 describes it, before its route table is known.
#[derive(Debug, Clone)]
pub struct RawSubnet {
    pub id: String,
    pub vpc_id: String,
    pub name: Option<String>,
    pub cidr: String,
    pub availability_zone: String,
    pub available_ips: i32,
    pub auto_assign_public_ip: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subnet {
    pub id: String,
    pub name: Option<String>,
    pub cidr: String,
    pub availability_zone: String,
    pub available_ips: i32,
    pub auto_assign_public_ip: bool,
    pub kind: SubnetKind,
    pub route_table_id: Option<String>,
    pub explicit_route_table: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TargetType {
    Local,
    InternetGateway,
    NatGateway,
    Endpoint,
    Other,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    pub destination: String,
    pub target: String,
    pub target_type: TargetType,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteTable {
    pub id: String,
    pub name: Option<String>,
    pub main: bool,
    pub subnet_ids: Vec<String>,
    pub routes: Vec<Route>,
}

#[derive(Debug, Clone, Serialize)]
pub struct InternetGateway {
    pub id: String,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NatGateway {
    pub id: String,
    pub name: Option<String>,
    pub state: String,
    pub subnet_id: String,
    pub public_ip: Option<String>,
    #[serde(skip)]
    pub allocation_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    pub id: String,
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub state: String,
    pub route_table_ids: Vec<String>,
    pub subnet_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Inbound,
    Outbound,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityRule {
    pub id: String,
    #[serde(skip)]
    pub group_id: String,
    pub direction: Direction,
    pub protocol: String,
    pub from_port: Option<i32>,
    pub to_port: Option<i32>,
    pub peer: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityGroup {
    pub id: String,
    pub name: String,
    pub description: String,
    pub is_default: bool,
    pub rules: Vec<SecurityRule>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NaclEntry {
    pub direction: Direction,
    pub rule_number: i32,
    pub protocol: String,
    pub from_port: Option<i32>,
    pub to_port: Option<i32>,
    pub cidr: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAcl {
    pub id: String,
    pub name: Option<String>,
    pub is_default: bool,
    pub subnet_ids: Vec<String>,
    pub entries: Vec<NaclEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: Option<String>,
    pub state: String,
    pub subnet_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum BlockerKind {
    Interface,
    LoadBalancer,
    Database,
    MountTarget,
    TransitGateway,
    /// Behind a network interface.
    Cache,
    ServerlessCache,
}

/// Something the console doesn't manage here that still uses the VPC. Databases, for example, have
/// no network interface in the emulator.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Blocker {
    pub id: String,
    pub kind: BlockerKind,
    pub description: String,
    pub load_balancer_arn: Option<String>,
    /// The one behind a network interface, or a serverless one.
    pub cache: Option<CacheRef>,
}

/// `subnet_ids`: those of its subnet group. It can be in any of them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Database {
    pub id: String,
    pub cluster: bool,
    pub engine: String,
    pub status: String,
    pub subnet_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CacheKind {
    Cluster,
    Group,
    Serverless,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CacheRef {
    pub id: String,
    pub kind: CacheKind,
}

/// `subnet_ids`: those it may live in.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cache {
    pub id: String,
    pub kind: CacheKind,
    pub engine: String,
    pub status: String,
    pub subnet_ids: Vec<String>,
    /// Empty for serverless caches: they name their subnets only.
    #[serde(skip)]
    pub vpc_id: String,
    /// The clusters behind its network interfaces.
    #[serde(skip)]
    pub member_ids: Vec<String>,
}

/// Something that lives in subnets without a network interface to show for it.
#[derive(Debug, Clone)]
pub struct NetworkUser {
    pub kind: BlockerKind,
    pub id: String,
    pub description: String,
    pub vpc_id: String,
    pub subnet_ids: Vec<String>,
    /// Empty for mount targets: theirs take a call for each.
    pub group_ids: Vec<String>,
    pub database: Option<Database>,
}

impl NetworkUser {
    pub fn as_blocker(&self) -> Blocker {
        Blocker {
            id: self.id.clone(),
            kind: self.kind,
            description: self.description.clone(),
            load_balancer_arn: None,
            cache: (self.kind == BlockerKind::ServerlessCache).then(|| CacheRef {
                id: self.id.clone(),
                kind: CacheKind::Serverless,
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBalancer {
    pub arn: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub scheme: String,
    pub state: String,
    pub subnet_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Topology {
    pub vpc: Vpc,
    pub subnets: Vec<Subnet>,
    pub route_tables: Vec<RouteTable>,
    pub internet_gateways: Vec<InternetGateway>,
    pub nat_gateways: Vec<NatGateway>,
    pub endpoints: Vec<Endpoint>,
    pub security_groups: Vec<SecurityGroup>,
    pub network_acls: Vec<NetworkAcl>,
    /// Not terminated. They block deleting the VPC.
    pub instances: Vec<Instance>,
    pub load_balancers: Vec<LoadBalancer>,
    pub databases: Vec<Database>,
    pub caches: Vec<Cache>,
    /// They also block deleting the VPC.
    pub blockers: Vec<Blocker>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Zone {
    pub name: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Deleted {
    pub kind: &'static str,
    pub id: String,
}

/// One step of deleting a VPC: call again until `done`.
#[derive(Debug, Clone, Serialize)]
pub struct DeleteStep {
    pub deleted: Vec<Deleted>,
    pub done: bool,
}

/// A subnet's own association with a route table.
#[derive(Debug, Clone)]
pub struct Association {
    pub id: String,
    pub route_table_id: String,
}

#[derive(Debug, Clone)]
pub struct NewSubnet {
    pub name: String,
    pub cidr: String,
    pub availability_zone: Option<String>,
    pub auto_assign_public_ip: bool,
}

#[derive(Debug, Clone)]
pub struct NewRule {
    pub direction: Direction,
    /// "tcp", "udp", "icmp" or "all".
    pub protocol: String,
    pub from_port: Option<i32>,
    pub to_port: Option<i32>,
    pub peer: String,
    pub description: String,
}

/// Resources the console can name at creation.
#[derive(Debug, Clone, Copy)]
pub enum Named {
    Vpc,
    Subnet,
    RouteTable,
    InternetGateway,
    NatGateway,
    ElasticIp,
}
