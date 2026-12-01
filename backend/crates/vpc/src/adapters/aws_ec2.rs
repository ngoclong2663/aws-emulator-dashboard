use async_trait::async_trait;
use aws_sdk_ec2::{
    Client,
    types::{
        AttributeBooleanValue, DomainType, Filter, IpPermission, IpRange, ResourceType,
        SecurityGroupRule, Tag as AwsTag, TagSpecification, UserIdGroupPair, VpcAttributeName,
        VpcCidrBlockStateCode,
    },
};
use shared::aws::{AwsClients, aws_failure};

use super::{caches, network_users};
use crate::{
    domain::{
        Association, Blocker, BlockerKind, Cache, Direction, Endpoint, Instance, InternetGateway,
        LoadBalancer, NaclEntry, Named, NatGateway, NetworkAcl, NetworkUser, NewRule, NewSubnet,
        RawSubnet, Route, RouteTable, SecurityGroup, SecurityRule, Tag, Vpc, Zone, cidr::Cidr,
        rules::target_type,
    },
    error::VpcError,
    ports::out::NetworkStore,
};

type R<T> = Result<T, VpcError>;

/// [`NetworkStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsNetworkStore {
    aws: AwsClients,
}

impl AwsNetworkStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn ec2(&self) -> R<Client> {
        Ok(self.aws.get().await?.ec2)
    }
}

fn filter(name: &str, value: &str) -> Filter {
    Filter::builder().name(name).values(value).build()
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn name_of(tags: &[AwsTag]) -> Option<String> {
    tags.iter()
        .find(|t| t.key() == Some("Name"))
        .and_then(|t| t.value())
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
}

/// The Name tag to set at creation, if there is a name.
fn name_tag(resource: Named, name: &str) -> Option<Vec<TagSpecification>> {
    let kind = match resource {
        Named::Vpc => ResourceType::Vpc,
        Named::Subnet => ResourceType::Subnet,
        Named::RouteTable => ResourceType::RouteTable,
        Named::InternetGateway => ResourceType::InternetGateway,
        Named::NatGateway => ResourceType::Natgateway,
        Named::ElasticIp => ResourceType::ElasticIp,
    };
    (!name.is_empty()).then(|| {
        vec![
            TagSpecification::builder()
                .resource_type(kind)
                .tags(AwsTag::builder().key("Name").value(name).build())
                .build(),
        ]
    })
}

/// -1 means "any"; it carries no information in the console.
fn port(value: Option<i32>) -> Option<i32> {
    value.filter(|p| *p >= 0)
}

fn direction(egress: Option<bool>) -> Direction {
    if egress.unwrap_or(false) {
        Direction::Outbound
    } else {
        Direction::Inbound
    }
}

fn vpc(v: &aws_sdk_ec2::types::Vpc) -> Vpc {
    Vpc {
        id: owned(v.vpc_id()),
        name: name_of(v.tags()),
        cidrs: v
            .cidr_block_association_set()
            .iter()
            .filter(|c| {
                c.cidr_block_state().and_then(|s| s.state())
                    == Some(&VpcCidrBlockStateCode::Associated)
            })
            .map(|c| owned(c.cidr_block()))
            .collect(),
        is_default: v.is_default().unwrap_or(false),
        state: owned(v.state().map(|s| s.as_str())),
        dns_support: false,
        dns_hostnames: false,
        tags: v
            .tags()
            .iter()
            .map(|t| Tag {
                key: owned(t.key()),
                value: owned(t.value()),
            })
            .collect(),
    }
}

fn route(r: &aws_sdk_ec2::types::Route) -> Route {
    let target = r
        .nat_gateway_id()
        .or(r.gateway_id())
        .or(r.transit_gateway_id())
        .or(r.vpc_peering_connection_id())
        .or(r.network_interface_id())
        .or(r.instance_id())
        .or(r.egress_only_internet_gateway_id());
    Route {
        destination: owned(
            r.destination_cidr_block()
                .or(r.destination_ipv6_cidr_block())
                .or(r.destination_prefix_list_id()),
        ),
        target: owned(target),
        target_type: target_type(target.unwrap_or_default()),
        state: r.state().map_or("active", |s| s.as_str()).to_owned(),
    }
}

fn rule(r: &SecurityGroupRule) -> SecurityRule {
    SecurityRule {
        id: owned(r.security_group_rule_id()),
        group_id: owned(r.group_id()),
        direction: direction(r.is_egress()),
        protocol: r.ip_protocol().unwrap_or("-1").to_owned(),
        from_port: port(r.from_port()),
        to_port: port(r.to_port()),
        peer: owned(
            r.cidr_ipv4()
                .or(r.cidr_ipv6())
                .or(r.referenced_group_info().and_then(|g| g.group_id()))
                .or(r.prefix_list_id()),
        ),
        description: r.description().filter(|d| !d.is_empty()).map(str::to_owned),
    }
}

fn permission(rule: &NewRule) -> IpPermission {
    let description = Some(rule.description.clone()).filter(|d| !d.is_empty());
    let builder = IpPermission::builder();
    let builder = match Cidr::parse(&rule.peer) {
        Some(cidr) => builder.ip_ranges(
            IpRange::builder()
                .cidr_ip(cidr.to_string())
                .set_description(description)
                .build(),
        ),
        None => builder.user_id_group_pairs(
            UserIdGroupPair::builder()
                .group_id(&rule.peer)
                .set_description(description)
                .build(),
        ),
    };
    match rule.protocol.as_str() {
        "all" => builder.ip_protocol("-1"),
        "icmp" => builder.ip_protocol("icmp").from_port(-1).to_port(-1),
        protocol => builder
            .ip_protocol(protocol)
            .set_from_port(rule.from_port)
            .set_to_port(rule.to_port),
    }
    .build()
}

/// Every item of a paginated call.
macro_rules! all {
    ($request:expr) => {
        $request
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

/// Sends a request and maps its error.
macro_rules! send {
    ($request:expr) => {
        $request.send().await.map_err(aws_failure)?
    };
}

#[async_trait]
impl NetworkStore for AwsNetworkStore {
    async fn vpcs(&self) -> R<Vec<Vpc>> {
        let vpcs = all!(self.ec2().await?.describe_vpcs());
        Ok(vpcs.iter().map(vpc).collect())
    }

    async fn vpc(&self, id: &str) -> R<Vpc> {
        let ec2 = self.ec2().await?;
        let out = send!(ec2.describe_vpcs().vpc_ids(id));
        let mut found = out.vpcs().first().map(vpc).ok_or(VpcError::NotFound)?;
        let attribute = |name| ec2.describe_vpc_attribute().vpc_id(id).attribute(name);
        found.dns_support = send!(attribute(VpcAttributeName::EnableDnsSupport))
            .enable_dns_support()
            .and_then(|a| a.value())
            .unwrap_or(false);
        found.dns_hostnames = send!(attribute(VpcAttributeName::EnableDnsHostnames))
            .enable_dns_hostnames()
            .and_then(|a| a.value())
            .unwrap_or(false);
        Ok(found)
    }

    async fn zones(&self) -> R<Vec<Zone>> {
        let out = send!(self.ec2().await?.describe_availability_zones());
        Ok(out
            .availability_zones()
            .iter()
            .map(|z| Zone {
                name: owned(z.zone_name()),
                id: owned(z.zone_id()),
            })
            .collect())
    }

    async fn subnets(&self, vpc: Option<&str>) -> R<Vec<RawSubnet>> {
        let filters = vpc.map(|id| vec![filter("vpc-id", id)]);
        let subnets = all!(self.ec2().await?.describe_subnets().set_filters(filters));
        Ok(subnets
            .iter()
            .map(|s| RawSubnet {
                id: owned(s.subnet_id()),
                vpc_id: owned(s.vpc_id()),
                name: name_of(s.tags()),
                cidr: owned(s.cidr_block()),
                availability_zone: owned(s.availability_zone()),
                available_ips: s.available_ip_address_count().unwrap_or(0),
                auto_assign_public_ip: s.map_public_ip_on_launch().unwrap_or(false),
            })
            .collect())
    }

    async fn route_tables(&self, vpc: &str) -> R<Vec<RouteTable>> {
        let tables = all!(
            self.ec2()
                .await?
                .describe_route_tables()
                .filters(filter("vpc-id", vpc))
        );
        Ok(tables
            .iter()
            .map(|t| RouteTable {
                id: owned(t.route_table_id()),
                name: name_of(t.tags()),
                main: t.associations().iter().any(|a| a.main() == Some(true)),
                subnet_ids: t
                    .associations()
                    .iter()
                    .filter_map(|a| a.subnet_id().map(str::to_owned))
                    .collect(),
                routes: t.routes().iter().map(route).collect(),
            })
            .collect())
    }

    async fn internet_gateways(&self, vpc: &str) -> R<Vec<InternetGateway>> {
        let gateways = all!(
            self.ec2()
                .await?
                .describe_internet_gateways()
                .filters(filter("attachment.vpc-id", vpc))
        );
        Ok(gateways
            .iter()
            .map(|g| InternetGateway {
                id: owned(g.internet_gateway_id()),
                name: name_of(g.tags()),
            })
            .collect())
    }

    async fn nat_gateways(&self, vpc: &str) -> R<Vec<NatGateway>> {
        let gateways = all!(
            self.ec2()
                .await?
                .describe_nat_gateways()
                .filter(filter("vpc-id", vpc))
        );
        Ok(gateways
            .iter()
            .map(|n| NatGateway {
                id: owned(n.nat_gateway_id()),
                name: name_of(n.tags()),
                state: owned(n.state().map(|s| s.as_str())),
                subnet_id: owned(n.subnet_id()),
                public_ip: n
                    .nat_gateway_addresses()
                    .first()
                    .and_then(|a| a.public_ip())
                    .map(str::to_owned),
                allocation_ids: n
                    .nat_gateway_addresses()
                    .iter()
                    .filter_map(|a| a.allocation_id().map(str::to_owned))
                    .collect(),
            })
            .filter(|n| n.state != "deleted")
            .collect())
    }

    async fn nat_state(&self, id: &str) -> R<String> {
        let out = send!(
            self.ec2()
                .await?
                .describe_nat_gateways()
                .nat_gateway_ids(id)
        );
        Ok(owned(
            out.nat_gateways()
                .first()
                .and_then(|n| n.state())
                .map(|s| s.as_str()),
        ))
    }

    async fn endpoints(&self, vpc: &str) -> R<Vec<Endpoint>> {
        let endpoints = all!(
            self.ec2()
                .await?
                .describe_vpc_endpoints()
                .filters(filter("vpc-id", vpc))
        );
        Ok(endpoints
            .iter()
            .map(|e| Endpoint {
                id: owned(e.vpc_endpoint_id()),
                service: owned(e.service_name()),
                kind: owned(e.vpc_endpoint_type().map(|t| t.as_str())),
                state: owned(e.state().map(|s| s.as_str())),
                route_table_ids: e.route_table_ids().to_vec(),
                subnet_ids: e.subnet_ids().to_vec(),
            })
            .filter(|e| !e.state.eq_ignore_ascii_case("deleted"))
            .collect())
    }

    async fn security_groups(&self, vpc: &str) -> R<Vec<SecurityGroup>> {
        let ec2 = self.ec2().await?;
        let groups = all!(
            ec2.describe_security_groups()
                .filters(filter("vpc-id", vpc))
        );
        let ids: Vec<String> = groups.iter().map(|g| owned(g.group_id())).collect();
        let rules: Vec<SecurityRule> = if ids.is_empty() {
            Vec::new()
        } else {
            let of_groups = Filter::builder()
                .name("group-id")
                .set_values(Some(ids))
                .build();
            all!(ec2.describe_security_group_rules().filters(of_groups))
                .iter()
                .map(rule)
                .collect()
        };
        Ok(groups
            .iter()
            .map(|g| SecurityGroup {
                id: owned(g.group_id()),
                name: owned(g.group_name()),
                description: owned(g.description()),
                is_default: g.group_name() == Some("default"),
                rules: rules
                    .iter()
                    .filter(|r| Some(r.group_id.as_str()) == g.group_id())
                    .cloned()
                    .collect(),
            })
            .collect())
    }

    async fn network_acls(&self, vpc: &str) -> R<Vec<NetworkAcl>> {
        let acls = all!(
            self.ec2()
                .await?
                .describe_network_acls()
                .filters(filter("vpc-id", vpc))
        );
        Ok(acls
            .iter()
            .map(|a| NetworkAcl {
                id: owned(a.network_acl_id()),
                name: name_of(a.tags()),
                is_default: a.is_default().unwrap_or(false),
                subnet_ids: a
                    .associations()
                    .iter()
                    .map(|s| owned(s.subnet_id()))
                    .collect(),
                entries: a
                    .entries()
                    .iter()
                    .map(|e| NaclEntry {
                        direction: direction(e.egress()),
                        rule_number: e.rule_number().unwrap_or(0),
                        protocol: e.protocol().unwrap_or("-1").to_owned(),
                        from_port: port(e.port_range().and_then(|p| p.from())),
                        to_port: port(e.port_range().and_then(|p| p.to())),
                        cidr: owned(e.cidr_block().or(e.ipv6_cidr_block())),
                        action: owned(e.rule_action().map(|a| a.as_str())),
                    })
                    .collect(),
            })
            .collect())
    }

    async fn instances(&self, vpc: &str) -> R<Vec<Instance>> {
        let reservations = all!(
            self.ec2()
                .await?
                .describe_instances()
                .filters(filter("vpc-id", vpc))
        );
        Ok(reservations
            .iter()
            .flat_map(|r| r.instances())
            .map(|i| Instance {
                id: owned(i.instance_id()),
                name: name_of(i.tags()),
                state: owned(i.state().and_then(|s| s.name()).map(|n| n.as_str())),
                subnet_id: i.subnet_id().map(str::to_owned),
            })
            .filter(|i| i.state != "terminated")
            .collect())
    }

    async fn blockers(&self, vpc: &str) -> R<Vec<Blocker>> {
        let interfaces = all!(
            self.ec2()
                .await?
                .describe_network_interfaces()
                .filters(filter("vpc-id", vpc))
        );
        Ok(interfaces
            .iter()
            .filter(|n| {
                let managed_here = matches!(
                    n.interface_type().map(|t| t.as_str()),
                    Some("vpc_endpoint" | "gateway_load_balancer_endpoint" | "natGateway")
                );
                let of_instance = n.attachment().and_then(|a| a.instance_id()).is_some();
                !managed_here && !of_instance
            })
            .map(|n| Blocker {
                id: owned(n.network_interface_id()),
                kind: BlockerKind::Interface,
                description: owned(n.description()),
                load_balancer_arn: None,
                cache: None,
            })
            .collect())
    }

    async fn network_users(&self) -> R<Vec<NetworkUser>> {
        network_users::network_users(&self.aws.get().await?).await
    }

    async fn caches(&self) -> R<Vec<Cache>> {
        caches::caches(&self.aws.get().await?).await
    }

    async fn mount_target_groups(&self, id: &str) -> R<Vec<String>> {
        network_users::mount_target_groups(&self.aws.get().await?, id).await
    }

    /// The API has no VPC filter, so every load balancer is read.
    async fn load_balancers(&self, vpc: &str) -> R<Vec<LoadBalancer>> {
        let found = all!(self.aws.get().await?.elb.describe_load_balancers());
        let mut mine: Vec<_> = found.iter().filter(|l| l.vpc_id() == Some(vpc)).collect();
        mine.sort_by(|a, b| {
            (a.load_balancer_name(), a.load_balancer_arn())
                .cmp(&(b.load_balancer_name(), b.load_balancer_arn()))
        });
        Ok(mine
            .into_iter()
            .map(|l| {
                let mut zones: Vec<_> = l
                    .availability_zones()
                    .iter()
                    .map(|z| (owned(z.zone_name()), owned(z.subnet_id())))
                    .collect();
                zones.sort();
                LoadBalancer {
                    arn: owned(l.load_balancer_arn()),
                    name: owned(l.load_balancer_name()),
                    kind: owned(l.r#type().map(|t| t.as_str())),
                    scheme: owned(l.scheme().map(|s| s.as_str())),
                    state: owned(l.state().and_then(|s| s.code()).map(|c| c.as_str())),
                    subnet_ids: zones.into_iter().map(|(_, subnet)| subnet).collect(),
                }
            })
            .collect())
    }

    async fn association(&self, subnet: &str) -> R<Option<Association>> {
        let tables = send!(
            self.ec2()
                .await?
                .describe_route_tables()
                .filters(filter("association.subnet-id", subnet))
        );
        Ok(tables
            .route_tables()
            .iter()
            .flat_map(|t| t.associations())
            .find(|a| a.subnet_id() == Some(subnet))
            .map(|a| Association {
                id: owned(a.route_table_association_id()),
                route_table_id: owned(a.route_table_id()),
            }))
    }

    async fn create_vpc(&self, name: &str, cidr: &str) -> R<String> {
        let out = send!(
            self.ec2()
                .await?
                .create_vpc()
                .cidr_block(cidr)
                .set_tag_specifications(name_tag(Named::Vpc, name))
        );
        Ok(owned(out.vpc().and_then(|v| v.vpc_id())))
    }

    async fn enable_dns_hostnames(&self, vpc: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .modify_vpc_attribute()
                .vpc_id(vpc)
                .enable_dns_hostnames(AttributeBooleanValue::builder().value(true).build())
        );
        Ok(())
    }

    async fn create_subnet(&self, vpc: &str, subnet: &NewSubnet) -> R<String> {
        let ec2 = self.ec2().await?;
        let out = send!(
            ec2.create_subnet()
                .vpc_id(vpc)
                .cidr_block(&subnet.cidr)
                .set_availability_zone(subnet.availability_zone.clone())
                .set_tag_specifications(name_tag(Named::Subnet, &subnet.name))
        );
        let id = owned(out.subnet().and_then(|s| s.subnet_id()));
        if subnet.auto_assign_public_ip {
            send!(
                ec2.modify_subnet_attribute()
                    .subnet_id(&id)
                    .map_public_ip_on_launch(AttributeBooleanValue::builder().value(true).build())
            );
        }
        Ok(id)
    }

    async fn create_route_table(&self, vpc: &str, name: &str) -> R<String> {
        let out = send!(
            self.ec2()
                .await?
                .create_route_table()
                .vpc_id(vpc)
                .set_tag_specifications(name_tag(Named::RouteTable, name))
        );
        Ok(owned(out.route_table().and_then(|t| t.route_table_id())))
    }

    async fn create_internet_gateway(&self, vpc: &str, name: &str) -> R<String> {
        let ec2 = self.ec2().await?;
        let out = send!(
            ec2.create_internet_gateway()
                .set_tag_specifications(name_tag(Named::InternetGateway, name))
        );
        let id = owned(out.internet_gateway().and_then(|g| g.internet_gateway_id()));
        send!(
            ec2.attach_internet_gateway()
                .vpc_id(vpc)
                .internet_gateway_id(&id)
        );
        Ok(id)
    }

    async fn create_nat_gateway(&self, subnet: &str, name: &str) -> R<String> {
        let ec2 = self.ec2().await?;
        let address = send!(
            ec2.allocate_address()
                .domain(DomainType::Vpc)
                .set_tag_specifications(name_tag(Named::ElasticIp, name))
        );
        let out = send!(
            ec2.create_nat_gateway()
                .subnet_id(subnet)
                .set_allocation_id(address.allocation_id().map(str::to_owned))
                .set_tag_specifications(name_tag(Named::NatGateway, name))
        );
        Ok(owned(out.nat_gateway().and_then(|n| n.nat_gateway_id())))
    }

    async fn create_route(&self, table: &str, destination: &str, target: &str) -> R<()> {
        let request = self
            .ec2()
            .await?
            .create_route()
            .route_table_id(table)
            .destination_cidr_block(destination);
        send!(if target.starts_with("nat-") {
            request.nat_gateway_id(target)
        } else {
            request.gateway_id(target)
        });
        Ok(())
    }

    async fn associate(&self, table: &str, subnet: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .associate_route_table()
                .route_table_id(table)
                .subnet_id(subnet)
        );
        Ok(())
    }

    async fn replace_association(&self, association: &str, table: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .replace_route_table_association()
                .association_id(association)
                .route_table_id(table)
        );
        Ok(())
    }

    async fn disassociate(&self, association: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .disassociate_route_table()
                .association_id(association)
        );
        Ok(())
    }

    async fn create_group(&self, vpc: &str, name: &str, description: &str) -> R<String> {
        let out = send!(
            self.ec2()
                .await?
                .create_security_group()
                .vpc_id(vpc)
                .group_name(name)
                .description(description)
        );
        Ok(owned(out.group_id()))
    }

    async fn create_rule(&self, group: &str, rule: &NewRule) -> R<String> {
        let ec2 = self.ec2().await?;
        let permission = permission(rule);
        let id = |rules: &[SecurityGroupRule]| {
            owned(rules.first().and_then(|r| r.security_group_rule_id()))
        };
        Ok(match rule.direction {
            Direction::Inbound => id(send!(
                ec2.authorize_security_group_ingress()
                    .group_id(group)
                    .ip_permissions(permission)
            )
            .security_group_rules()),
            Direction::Outbound => id(send!(
                ec2.authorize_security_group_egress()
                    .group_id(group)
                    .ip_permissions(permission)
            )
            .security_group_rules()),
        })
    }

    async fn delete_vpc(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_vpc().vpc_id(id));
        Ok(())
    }

    async fn delete_subnet(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_subnet().subnet_id(id));
        Ok(())
    }

    async fn delete_route_table(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_route_table().route_table_id(id));
        Ok(())
    }

    async fn delete_route(&self, table: &str, destination: &str) -> R<()> {
        let request = self.ec2().await?.delete_route().route_table_id(table);
        send!(if destination.contains(':') {
            request.destination_ipv6_cidr_block(destination)
        } else {
            request.destination_cidr_block(destination)
        });
        Ok(())
    }

    async fn delete_group(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_security_group().group_id(id));
        Ok(())
    }

    async fn delete_rule(&self, group: &str, rule: &str, inbound: bool) -> R<()> {
        let ec2 = self.ec2().await?;
        if inbound {
            send!(
                ec2.revoke_security_group_ingress()
                    .group_id(group)
                    .security_group_rule_ids(rule)
            );
        } else {
            send!(
                ec2.revoke_security_group_egress()
                    .group_id(group)
                    .security_group_rule_ids(rule)
            );
        }
        Ok(())
    }

    async fn delete_endpoints(&self, ids: &[String]) -> R<()> {
        let out = send!(
            self.ec2()
                .await?
                .delete_vpc_endpoints()
                .set_vpc_endpoint_ids(Some(ids.to_vec()))
        );
        match out.unsuccessful().first() {
            None => Ok(()),
            Some(item) => Err(VpcError::conflict(
                "DEPENDENCY_VIOLATION",
                item.error()
                    .and_then(|e| e.message())
                    .unwrap_or("An endpoint could not be deleted"),
            )),
        }
    }

    async fn delete_nat_gateway(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_nat_gateway().nat_gateway_id(id));
        Ok(())
    }

    async fn release_address(&self, allocation: &str) -> R<()> {
        send!(
            self.ec2()
                .await?
                .release_address()
                .allocation_id(allocation)
        );
        Ok(())
    }

    async fn delete_internet_gateway(&self, vpc: &str, id: &str) -> R<()> {
        let ec2 = self.ec2().await?;
        send!(
            ec2.detach_internet_gateway()
                .vpc_id(vpc)
                .internet_gateway_id(id)
        );
        send!(ec2.delete_internet_gateway().internet_gateway_id(id));
        Ok(())
    }

    async fn delete_network_acl(&self, id: &str) -> R<()> {
        send!(self.ec2().await?.delete_network_acl().network_acl_id(id));
        Ok(())
    }
}
