use async_trait::async_trait;

use crate::{
    domain::{
        Association, Blocker, Cache, Endpoint, Instance, InternetGateway, LoadBalancer, NatGateway,
        NetworkAcl, NetworkUser, NewRule, NewSubnet, RawSubnet, RouteTable, SecurityGroup, Vpc,
        Zone,
    },
    error::VpcError,
};

type R<T> = Result<T, VpcError>;

/// What the module needs from EC2. Lists are unsorted.
#[async_trait]
pub trait NetworkStore: Send + Sync + 'static {
    /// Every VPC. DNS settings are not filled in: see [`NetworkStore::vpc`].
    async fn vpcs(&self) -> R<Vec<Vpc>>;
    async fn vpc(&self, id: &str) -> R<Vpc>;
    async fn zones(&self) -> R<Vec<Zone>>;
    /// Of one VPC, or all.
    async fn subnets(&self, vpc: Option<&str>) -> R<Vec<RawSubnet>>;
    async fn route_tables(&self, vpc: &str) -> R<Vec<RouteTable>>;
    async fn internet_gateways(&self, vpc: &str) -> R<Vec<InternetGateway>>;
    /// Without deleted ones.
    async fn nat_gateways(&self, vpc: &str) -> R<Vec<NatGateway>>;
    async fn nat_state(&self, id: &str) -> R<String>;
    async fn endpoints(&self, vpc: &str) -> R<Vec<Endpoint>>;
    /// With their rules.
    async fn security_groups(&self, vpc: &str) -> R<Vec<SecurityGroup>>;
    async fn network_acls(&self, vpc: &str) -> R<Vec<NetworkAcl>>;
    /// Without terminated ones.
    async fn instances(&self, vpc: &str) -> R<Vec<Instance>>;
    /// Interfaces that aren't of instances, endpoints or NAT gateways.
    async fn blockers(&self, vpc: &str) -> R<Vec<Blocker>>;
    /// In the emulator none of these has a network interface, so EC2 would delete the network under
    /// them (measured).
    async fn network_users(&self) -> R<Vec<NetworkUser>>;
    async fn mount_target_groups(&self, id: &str) -> R<Vec<String>>;
    /// All of them, nodes of replication groups inside their group.
    async fn caches(&self) -> R<Vec<Cache>>;
    /// By name, each with its subnets in zone order.
    async fn load_balancers(&self, vpc: &str) -> R<Vec<LoadBalancer>>;
    async fn association(&self, subnet: &str) -> R<Option<Association>>;

    async fn create_vpc(&self, name: &str, cidr: &str) -> R<String>;
    async fn enable_dns_hostnames(&self, vpc: &str) -> R<()>;
    async fn create_subnet(&self, vpc: &str, subnet: &NewSubnet) -> R<String>;
    async fn create_route_table(&self, vpc: &str, name: &str) -> R<String>;
    /// Creates a gateway and attaches it.
    async fn create_internet_gateway(&self, vpc: &str, name: &str) -> R<String>;
    /// Allocates an Elastic IP and creates a NAT gateway with it.
    async fn create_nat_gateway(&self, subnet: &str, name: &str) -> R<String>;
    /// `target` is an internet or NAT gateway ID.
    async fn create_route(&self, table: &str, destination: &str, target: &str) -> R<()>;
    async fn associate(&self, table: &str, subnet: &str) -> R<()>;
    async fn replace_association(&self, association: &str, table: &str) -> R<()>;
    async fn disassociate(&self, association: &str) -> R<()>;
    async fn create_group(&self, vpc: &str, name: &str, description: &str) -> R<String>;
    async fn create_rule(&self, group: &str, rule: &NewRule) -> R<String>;

    async fn delete_vpc(&self, id: &str) -> R<()>;
    async fn delete_subnet(&self, id: &str) -> R<()>;
    async fn delete_route_table(&self, id: &str) -> R<()>;
    async fn delete_route(&self, table: &str, destination: &str) -> R<()>;
    async fn delete_group(&self, id: &str) -> R<()>;
    async fn delete_rule(&self, group: &str, rule: &str, inbound: bool) -> R<()>;
    async fn delete_endpoints(&self, ids: &[String]) -> R<()>;
    async fn delete_nat_gateway(&self, id: &str) -> R<()>;
    async fn release_address(&self, allocation: &str) -> R<()>;
    /// Detaches and deletes.
    async fn delete_internet_gateway(&self, vpc: &str, id: &str) -> R<()>;
    async fn delete_network_acl(&self, id: &str) -> R<()>;
}
