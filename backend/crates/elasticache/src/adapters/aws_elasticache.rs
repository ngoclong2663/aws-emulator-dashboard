use std::collections::HashMap;

use async_trait::async_trait;
use aws_sdk_elasticache::{Client, primitives::DateTime, types as aws};
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        AppliedGroup, Auth, Cache, CacheDetails, Endpoint, Event, Kind, Node, Pair, Parameter,
        ParameterGroup, Shard, Snapshot, Subnet, SubnetGroup, User, UserGroup, rules,
    },
    error::ElastiCacheError,
    ports::out::CacheStore,
};

type R<T> = Result<T, ElastiCacheError>;

/// [`CacheStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsCacheStore {
    aws: AwsClients,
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

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_nanos(d.as_nanos()))
}

fn endpoint(e: Option<&aws::Endpoint>) -> Option<Endpoint> {
    let address = text(e.and_then(|e| e.address()))?;
    Some(Endpoint {
        served: rules::is_served(&address),
        address,
        port: e.and_then(|e| e.port()).unwrap_or(0),
    })
}

fn subnet_group(g: &aws::CacheSubnetGroup) -> SubnetGroup {
    let subnets = g.subnets().iter().map(|s| Subnet {
        id: owned(s.subnet_identifier()),
        zone: owned(s.subnet_availability_zone().and_then(|z| z.name())),
    });
    SubnetGroup {
        name: owned(g.cache_subnet_group_name()),
        description: owned(g.cache_subnet_group_description()),
        vpc_id: text(g.vpc_id()),
        subnets: subnets.collect(),
    }
}

/// The subnet group a cluster names.
fn network<'a>(c: Option<&aws::CacheCluster>, all: &'a [SubnetGroup]) -> Option<&'a SubnetGroup> {
    let name = c.and_then(|c| c.cache_subnet_group_name())?;
    all.iter().find(|g| g.name == name)
}

fn subnet_ids(group: Option<&SubnetGroup>) -> Vec<String> {
    let subnets = group.map(|g| g.subnets.as_slice()).unwrap_or_default();
    subnets.iter().map(|s| s.id.clone()).collect()
}

fn group_ids(c: Option<&aws::CacheCluster>) -> Vec<String> {
    let groups = c.map(|c| c.security_groups()).unwrap_or_default();
    groups
        .iter()
        .map(|g| owned(g.security_group_id()))
        .collect()
}

fn members<'a>(
    group: &aws::ReplicationGroup,
    clusters: &'a [aws::CacheCluster],
) -> Vec<&'a aws::CacheCluster> {
    let id = group.replication_group_id();
    let mut own: Vec<_> = clusters
        .iter()
        .filter(|c| c.replication_group_id() == id)
        .collect();
    own.sort_by(|a, b| a.cache_cluster_id().cmp(&b.cache_cluster_id()));
    own
}

/// Its version and network are those of its nodes.
fn group(g: &aws::ReplicationGroup, own: &[&aws::CacheCluster], networks: &[SubnetGroup]) -> Cache {
    let first = own.first().copied();
    Cache {
        id: owned(g.replication_group_id()),
        kind: Kind::Group,
        engine: owned(g.engine().or(first.and_then(|c| c.engine()))),
        engine_version: owned(first.and_then(|c| c.engine_version())),
        status: owned(g.status()),
        node_type: g.cache_node_type().map(str::to_owned),
        shard_count: g.node_groups().len(),
        node_count: g.member_clusters().len(),
        cluster_mode: g.cluster_enabled().unwrap_or(false),
        vpc_id: network(first, networks).and_then(|n| n.vpc_id.clone()),
        created_at: iso(g.replication_group_create_time()),
    }
}

fn cluster(c: &aws::CacheCluster, networks: &[SubnetGroup]) -> Cache {
    Cache {
        id: owned(c.cache_cluster_id()),
        kind: Kind::Cluster,
        engine: owned(c.engine()),
        engine_version: owned(c.engine_version()),
        status: owned(c.cache_cluster_status()),
        node_type: c.cache_node_type().map(str::to_owned),
        shard_count: 1,
        node_count: usize::try_from(c.num_cache_nodes().unwrap_or(0)).unwrap_or(0),
        cluster_mode: false,
        vpc_id: network(Some(c), networks).and_then(|n| n.vpc_id.clone()),
        created_at: iso(c.cache_cluster_create_time()),
    }
}

/// It names its subnets, not its VPC.
fn serverless(c: &aws::ServerlessCache, vpcs: &HashMap<String, String>) -> Cache {
    Cache {
        id: owned(c.serverless_cache_name()),
        kind: Kind::Serverless,
        engine: owned(c.engine()),
        engine_version: owned(c.full_engine_version()),
        status: owned(c.status()),
        node_type: None,
        shard_count: 0,
        node_count: 0,
        cluster_mode: false,
        vpc_id: c.subnet_ids().iter().find_map(|id| vpcs.get(id).cloned()),
        created_at: iso(c.create_time()),
    }
}

/// The node behind a member of a replication group: one cluster is one node.
fn member(m: &aws::NodeGroupMember, own: &[&aws::CacheCluster]) -> Node {
    let c = own
        .iter()
        .find(|c| c.cache_cluster_id() == m.cache_cluster_id());
    let first = c.and_then(|c| c.cache_nodes().first());
    Node {
        id: owned(m.cache_cluster_id()),
        role: text(m.current_role()),
        zone: c
            .and_then(|c| c.preferred_availability_zone())
            .map(str::to_owned),
        status: owned(c.and_then(|c| c.cache_cluster_status())),
        endpoint: endpoint(first.and_then(|n| n.endpoint())),
    }
}

fn parameter_group(c: Option<&aws::CacheCluster>) -> Option<AppliedGroup> {
    let group = c?.cache_parameter_group()?;
    Some(AppliedGroup {
        name: owned(group.cache_parameter_group_name()),
        status: owned(group.parameter_apply_status()),
    })
}

fn given(pairs: Vec<(&str, Option<String>)>) -> Vec<Pair> {
    pairs
        .into_iter()
        .filter_map(|(key, value)| {
            let value = value.filter(|v| !v.is_empty())?;
            Some(Pair {
                key: key.to_owned(),
                value,
            })
        })
        .collect()
}

fn trimmed(value: Option<&str>) -> Option<String> {
    text(value.map(str::trim))
}

impl AwsCacheStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn client(&self) -> R<Client> {
        Ok(self.aws.get().await?.elasticache)
    }

    async fn ec2(&self) -> R<aws_sdk_ec2::Client> {
        Ok(self.aws.get().await?.ec2)
    }

    /// With their nodes. Those of replication groups too.
    async fn clusters(&self, id: Option<&str>) -> R<Vec<aws::CacheCluster>> {
        let request = self.client().await?.describe_cache_clusters();
        Ok(all!(
            request
                .show_cache_node_info(true)
                .set_cache_cluster_id(id.map(str::to_owned))
        ))
    }

    async fn groups(&self, id: Option<&str>) -> R<Vec<aws::ReplicationGroup>> {
        let request = self.client().await?.describe_replication_groups();
        Ok(all!(
            request.set_replication_group_id(id.map(str::to_owned))
        ))
    }

    async fn serverless(&self, name: Option<&str>) -> R<Vec<aws::ServerlessCache>> {
        let request = self.client().await?.describe_serverless_caches();
        Ok(all!(
            request.set_serverless_cache_name(name.map(str::to_owned))
        ))
    }

    async fn vpc_of_subnets(&self) -> R<HashMap<String, String>> {
        let found = all!(self.ec2().await?.describe_subnets());
        Ok(found
            .iter()
            .map(|s| (owned(s.subnet_id()), owned(s.vpc_id())))
            .collect())
    }

    /// AWS refuses to list them while the cache changes.
    async fn tags(&self, arn: Option<&str>) -> R<Vec<Pair>> {
        let request = self.client().await?.list_tags_for_resource();
        let out = request
            .set_resource_name(arn.map(str::to_owned))
            .send()
            .await;
        let tags = out.map(|o| o.tag_list().to_vec()).unwrap_or_default();
        Ok(tags
            .iter()
            .map(|t| Pair {
                key: owned(t.key()),
                value: owned(t.value()),
            })
            .collect())
    }

    /// The last day's.
    async fn events(&self, id: &str, kind: aws::SourceType) -> R<Vec<Event>> {
        let request = self.client().await?.describe_events();
        let found = all!(
            request
                .source_identifier(id)
                .source_type(kind)
                .duration(1440)
        );
        Ok(found
            .iter()
            .map(|e| Event {
                at: iso(e.date()),
                message: owned(e.message()),
            })
            .collect())
    }

    async fn group_details(&self, id: &str) -> R<CacheDetails> {
        let (found, clusters, networks, events) = tokio::try_join!(
            self.groups(Some(id)),
            self.clusters(None),
            self.subnet_groups(),
            self.events(id, aws::SourceType::ReplicationGroup),
        )?;
        let g = found.first().ok_or(ElastiCacheError::NotFound)?;
        let own = members(g, &clusters);
        let first = own.first().copied();
        let shards = g.node_groups().iter().map(|s| Shard {
            id: owned(s.node_group_id()),
            slots: text(s.slots()),
            status: owned(s.status()),
            nodes: s
                .node_group_members()
                .iter()
                .map(|m| member(m, &own))
                .collect(),
        });
        let cluster_mode = g.cluster_enabled().unwrap_or(false);
        let shard = g.node_groups().first().filter(|_| !cluster_mode);
        let pending = g.pending_modified_values();
        let users = pending.and_then(|p| p.user_groups());
        let auth = if !g.user_group_ids().is_empty() {
            Auth::Users
        } else if g.auth_token_enabled().unwrap_or(false) {
            Auth::Token
        } else {
            Auth::None
        };
        Ok(CacheDetails {
            cache: group(g, &own, &networks),
            description: trimmed(g.description()),
            arn: owned(g.arn()),
            group_id: None,
            subnet_group: text(first.and_then(|c| c.cache_subnet_group_name())),
            subnet_ids: subnet_ids(network(first, &networks)),
            security_group_ids: group_ids(first),
            access: None,
            primary: endpoint(shard.and_then(|s| s.primary_endpoint())),
            reader: endpoint(shard.and_then(|s| s.reader_endpoint())),
            configuration: endpoint(g.configuration_endpoint().filter(|_| cluster_mode)),
            shards: shards.collect(),
            tls: g.transit_encryption_enabled().unwrap_or(false),
            auth,
            user_group_ids: g.user_group_ids().to_vec(),
            encrypted: g.at_rest_encryption_enabled().unwrap_or(false),
            automatic_failover: matches!(
                g.automatic_failover(),
                Some(
                    aws::AutomaticFailoverStatus::Enabled | aws::AutomaticFailoverStatus::Enabling
                )
            ),
            multi_az: g.multi_az() == Some(&aws::MultiAzStatus::Enabled),
            backup_days: g.snapshot_retention_limit().unwrap_or(0),
            backup_window: text(g.snapshot_window()),
            maintenance_window: text(first.and_then(|c| c.preferred_maintenance_window())),
            parameter_group: parameter_group(first),
            pending: given(vec![
                (
                    "AUTH token",
                    pending
                        .and_then(|p| p.auth_token_status())
                        .map(|s| s.as_str().to_owned()),
                ),
                (
                    "Automatic failover",
                    pending
                        .and_then(|p| p.automatic_failover_status())
                        .map(|s| s.as_str().to_owned()),
                ),
                (
                    "New primary",
                    text(pending.and_then(|p| p.primary_cluster_id())),
                ),
                (
                    "Users added",
                    users.map(|u| u.user_group_ids_to_add().join(", ")),
                ),
                (
                    "Users removed",
                    users.map(|u| u.user_group_ids_to_remove().join(", ")),
                ),
            ]),
            tags: self.tags(g.arn()).await?,
            events,
        })
    }

    async fn cluster_details(&self, id: &str) -> R<CacheDetails> {
        let (found, networks, events) = tokio::try_join!(
            self.clusters(Some(id)),
            self.subnet_groups(),
            self.events(id, aws::SourceType::CacheCluster),
        )?;
        let c = found.first().ok_or(ElastiCacheError::NotFound)?;
        let memcached = c.engine() == Some("memcached");
        let mut nodes: Vec<Node> = c
            .cache_nodes()
            .iter()
            .map(|n| Node {
                id: owned(n.cache_node_id()),
                role: None,
                zone: n.customer_availability_zone().map(str::to_owned),
                status: owned(n.cache_node_status()),
                endpoint: endpoint(n.endpoint()),
            })
            .collect();
        nodes.sort_by(|a, b| a.id.cmp(&b.id));
        let first = nodes.first().and_then(|n| n.endpoint.clone());
        let pending = c.pending_modified_values();
        let token = c.auth_token_enabled().unwrap_or(false);
        Ok(CacheDetails {
            cache: cluster(c, &networks),
            description: None,
            arn: owned(c.arn()),
            group_id: text(c.replication_group_id()),
            subnet_group: text(c.cache_subnet_group_name()),
            subnet_ids: subnet_ids(network(Some(c), &networks)),
            security_group_ids: group_ids(Some(c)),
            access: None,
            primary: first.filter(|_| !memcached),
            reader: None,
            configuration: endpoint(c.configuration_endpoint().filter(|_| memcached)),
            shards: vec![Shard {
                id: String::new(),
                slots: None,
                status: owned(c.cache_cluster_status()),
                nodes,
            }],
            tls: c.transit_encryption_enabled().unwrap_or(false),
            auth: if token { Auth::Token } else { Auth::None },
            user_group_ids: vec![],
            encrypted: c.at_rest_encryption_enabled().unwrap_or(false),
            automatic_failover: false,
            multi_az: false,
            backup_days: c.snapshot_retention_limit().unwrap_or(0),
            backup_window: text(c.snapshot_window()),
            maintenance_window: text(c.preferred_maintenance_window()),
            parameter_group: parameter_group(Some(c)),
            pending: given(vec![
                (
                    "AUTH token",
                    pending
                        .and_then(|p| p.auth_token_status())
                        .map(|s| s.as_str().to_owned()),
                ),
                ("Node type", text(pending.and_then(|p| p.cache_node_type()))),
                (
                    "Nodes",
                    pending
                        .and_then(|p| p.num_cache_nodes())
                        .map(|n| n.to_string()),
                ),
                (
                    "Engine version",
                    text(pending.and_then(|p| p.engine_version())),
                ),
            ]),
            tags: self.tags(c.arn()).await?,
            events,
        })
    }

    async fn serverless_details(&self, id: &str) -> R<CacheDetails> {
        let (found, vpcs, events) = tokio::try_join!(
            self.serverless(Some(id)),
            self.vpc_of_subnets(),
            self.events(id, aws::SourceType::ServerlessCache),
        )?;
        let c = found.first().ok_or(ElastiCacheError::NotFound)?;
        let users = text(c.user_group_id());
        Ok(CacheDetails {
            cache: serverless(c, &vpcs),
            description: trimmed(c.description()),
            arn: owned(c.arn()),
            group_id: None,
            subnet_group: None,
            subnet_ids: c.subnet_ids().to_vec(),
            security_group_ids: c.security_group_ids().to_vec(),
            access: None,
            primary: endpoint(c.endpoint()),
            reader: endpoint(c.reader_endpoint()),
            configuration: None,
            shards: vec![],
            // Always, for serverless caches.
            tls: true,
            auth: if users.is_some() {
                Auth::Users
            } else {
                Auth::None
            },
            user_group_ids: users.into_iter().collect(),
            encrypted: true,
            automatic_failover: false,
            multi_az: false,
            backup_days: c.snapshot_retention_limit().unwrap_or(0),
            backup_window: text(c.daily_snapshot_time()),
            maintenance_window: None,
            parameter_group: None,
            pending: vec![],
            tags: self.tags(c.arn()).await?,
            events,
        })
    }
}

#[async_trait]
impl CacheStore for AwsCacheStore {
    async fn caches(&self) -> R<Vec<Cache>> {
        let (groups, clusters, serverless_caches, networks) = tokio::try_join!(
            self.groups(None),
            self.clusters(None),
            self.serverless(None),
            self.subnet_groups(),
        )?;
        let vpcs = if serverless_caches.is_empty() {
            HashMap::new()
        } else {
            self.vpc_of_subnets().await?
        };
        let mut found: Vec<Cache> = groups
            .iter()
            .map(|g| group(g, &members(g, &clusters), &networks))
            .collect();
        let alone = |c: &&aws::CacheCluster| c.replication_group_id().is_none_or(str::is_empty);
        found.extend(clusters.iter().filter(alone).map(|c| cluster(c, &networks)));
        found.extend(serverless_caches.iter().map(|c| serverless(c, &vpcs)));
        Ok(found)
    }

    async fn cache(&self, kind: Kind, id: &str) -> R<CacheDetails> {
        match kind {
            Kind::Group => self.group_details(id).await,
            Kind::Cluster => self.cluster_details(id).await,
            Kind::Serverless => self.serverless_details(id).await,
        }
    }

    async fn lets_in(&self, groups: &[String]) -> R<bool> {
        let of_groups = aws_sdk_ec2::types::Filter::builder()
            .name("group-id")
            .set_values(Some(groups.to_vec()))
            .build();
        let request = self.ec2().await?.describe_security_group_rules();
        let found = all!(request.filters(of_groups));
        Ok(found.iter().any(|r| {
            let (from, to) = (r.from_port().unwrap_or(0), r.to_port().unwrap_or(0));
            !r.is_egress().unwrap_or(false)
                && rules::opens_port(r.ip_protocol().unwrap_or_default(), from, to)
        }))
    }

    async fn snapshots(&self) -> R<Vec<Snapshot>> {
        let client = self.client().await?;
        let own = all!(client.describe_snapshots());
        let of_serverless = all!(client.describe_serverless_cache_snapshots());
        let of_nodes = own.iter().map(|s| {
            let group = text(s.replication_group_id());
            Snapshot {
                name: owned(s.snapshot_name()),
                kind: if group.is_some() {
                    Kind::Group
                } else {
                    Kind::Cluster
                },
                source_id: group.unwrap_or_else(|| owned(s.cache_cluster_id())),
                snapshot_type: owned(s.snapshot_source()),
                status: owned(s.snapshot_status()),
                engine: owned(s.engine()),
                engine_version: owned(s.engine_version()),
                node_type: s.cache_node_type().map(str::to_owned),
                created_at: iso(s
                    .node_snapshots()
                    .first()
                    .and_then(|n| n.snapshot_create_time())),
            }
        });
        let of_serverless = of_serverless.iter().map(|s| {
            let source = s.serverless_cache_configuration();
            Snapshot {
                name: owned(s.serverless_cache_snapshot_name()),
                kind: Kind::Serverless,
                source_id: owned(source.and_then(|c| c.serverless_cache_name())),
                snapshot_type: owned(s.snapshot_type()),
                status: owned(s.status()),
                engine: owned(source.and_then(|c| c.engine())),
                engine_version: owned(source.and_then(|c| c.major_engine_version())),
                node_type: None,
                created_at: iso(s.create_time()),
            }
        });
        Ok(of_nodes.chain(of_serverless).collect())
    }

    async fn subnet_groups(&self) -> R<Vec<SubnetGroup>> {
        let found = all!(self.client().await?.describe_cache_subnet_groups());
        Ok(found.iter().map(subnet_group).collect())
    }

    async fn parameter_groups(&self) -> R<Vec<ParameterGroup>> {
        let found = all!(self.client().await?.describe_cache_parameter_groups());
        Ok(found
            .iter()
            .map(|g| ParameterGroup {
                name: owned(g.cache_parameter_group_name()),
                family: owned(g.cache_parameter_group_family()),
                description: owned(g.description()),
            })
            .collect())
    }

    async fn parameters(&self, group: &str) -> R<Vec<Parameter>> {
        // Unlike the others, its paginator has no `items()`.
        let request = self.client().await?.describe_cache_parameters();
        let pages = request
            .cache_parameter_group_name(group)
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(pages
            .iter()
            .flat_map(|p| p.parameters())
            .map(|p| Parameter {
                name: owned(p.parameter_name()),
                value: text(p.parameter_value()),
                source: owned(p.source()),
                change_type: owned(p.change_type().map(|c| c.as_str())),
                modifiable: p.is_modifiable().unwrap_or(false),
                description: text(p.description()),
            })
            .collect())
    }

    async fn users(&self) -> R<Vec<User>> {
        let found = all!(self.client().await?.describe_users());
        Ok(found
            .iter()
            .map(|u| {
                let auth = u.authentication();
                User {
                    id: owned(u.user_id()),
                    name: owned(u.user_name()),
                    engine: owned(u.engine()),
                    status: owned(u.status()),
                    access: owned(u.access_string()),
                    authentication: owned(auth.and_then(|a| a.r#type()).map(|t| t.as_str())),
                    password_count: auth.and_then(|a| a.password_count()).unwrap_or(0),
                    group_ids: u.user_group_ids().to_vec(),
                }
            })
            .collect())
    }

    async fn user_groups(&self) -> R<Vec<UserGroup>> {
        let found = all!(self.client().await?.describe_user_groups());
        Ok(found
            .iter()
            .map(|g| UserGroup {
                id: owned(g.user_group_id()),
                engine: owned(g.engine()),
                status: owned(g.status()),
                user_ids: g.user_ids().to_vec(),
                replication_group_ids: g.replication_groups().to_vec(),
                serverless_cache_ids: g.serverless_caches().to_vec(),
            })
            .collect())
    }
}
