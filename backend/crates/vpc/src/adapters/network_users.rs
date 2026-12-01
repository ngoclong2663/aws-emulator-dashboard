use aws_sdk_ec2::types::TransitGatewayAttachmentState as State;
use aws_sdk_rds::types::{DbSubnetGroup, VpcSecurityGroupMembership};
use shared::aws::{Clients, aws_failure};

use crate::{
    domain::{BlockerKind, Database, NetworkUser},
    error::VpcError,
};

type R<T> = Result<T, VpcError>;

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

fn sorted(ids: &[String]) -> Vec<String> {
    let mut ids = ids.to_vec();
    ids.sort();
    ids
}

fn network_of(groups: &[DbSubnetGroup], name: Option<&str>) -> (String, Vec<String>) {
    let group = groups.iter().find(|g| g.db_subnet_group_name() == name);
    let subnets = group.map(|g| g.subnets()).unwrap_or_default();
    (
        owned(group.and_then(|g| g.vpc_id())),
        subnets
            .iter()
            .map(|s| owned(s.subnet_identifier()))
            .collect(),
    )
}

fn group_ids(list: &[VpcSecurityGroupMembership]) -> Vec<String> {
    list.iter()
        .map(|g| owned(g.vpc_security_group_id()))
        .collect()
}

/// RDS and Aurora, and also DocumentDB and Neptune: the RDS API lists them all (measured).
/// Cluster members are covered by their cluster.
async fn databases(aws: &Clients) -> R<Vec<NetworkUser>> {
    let instances = all!(aws.rds.describe_db_instances());
    let clusters = all!(aws.rds.describe_db_clusters());
    let groups = all!(aws.rds.describe_db_subnet_groups());
    let single = instances
        .iter()
        .filter(|i| i.db_cluster_identifier().unwrap_or_default().is_empty())
        .map(|i| {
            let id = owned(i.db_instance_identifier());
            let name = i.db_subnet_group().and_then(|g| g.db_subnet_group_name());
            let (vpc_id, subnet_ids) = network_of(&groups, name);
            let database = Some(Database {
                id: id.clone(),
                cluster: false,
                engine: owned(i.engine()),
                status: owned(i.db_instance_status()),
                subnet_ids: sorted(&subnet_ids),
            });
            NetworkUser {
                kind: BlockerKind::Database,
                description: format!("database {id}"),
                id,
                vpc_id,
                subnet_ids,
                group_ids: group_ids(i.vpc_security_groups()),
                database,
            }
        });
    let clustered = clusters.iter().map(|c| {
        let id = owned(c.db_cluster_identifier());
        let (vpc_id, subnet_ids) = network_of(&groups, c.db_subnet_group());
        let database = Some(Database {
            id: id.clone(),
            cluster: true,
            engine: owned(c.engine()),
            status: owned(c.status()),
            subnet_ids: sorted(&subnet_ids),
        });
        NetworkUser {
            kind: BlockerKind::Database,
            description: format!("database cluster {id}"),
            id,
            vpc_id,
            subnet_ids,
            group_ids: group_ids(c.vpc_security_groups()),
            database,
        }
    });
    Ok(single.chain(clustered).collect())
}

async fn mount_targets(aws: &Clients) -> R<Vec<NetworkUser>> {
    let mut found = Vec::new();
    for system in all!(aws.efs.describe_file_systems()) {
        let id = system.file_system_id();
        let targets = all!(aws.efs.describe_mount_targets().file_system_id(id));
        found.extend(targets.iter().map(|m| NetworkUser {
            kind: BlockerKind::MountTarget,
            id: m.mount_target_id().to_owned(),
            description: format!("mount target of file system {id}"),
            vpc_id: owned(m.vpc_id()),
            subnet_ids: vec![m.subnet_id().to_owned()],
            group_ids: vec![],
            database: None,
        }));
    }
    Ok(found)
}

async fn gateway_attachments(aws: &Clients) -> R<Vec<NetworkUser>> {
    let gone = |state: Option<&State>| {
        matches!(
            state,
            Some(State::Deleted | State::Deleting | State::Rejected | State::Failed)
        )
    };
    let found = all!(aws.ec2.describe_transit_gateway_vpc_attachments());
    Ok(found
        .iter()
        .filter(|a| !gone(a.state()))
        .map(|a| {
            let id = owned(a.transit_gateway_attachment_id());
            NetworkUser {
                kind: BlockerKind::TransitGateway,
                description: format!("transit gateway attachment {id}"),
                id,
                vpc_id: owned(a.vpc_id()),
                subnet_ids: a.subnet_ids().to_vec(),
                group_ids: vec![],
                database: None,
            }
        })
        .collect())
}

/// Clusters and replication groups have interfaces, serverless caches don't. They name their
/// subnets, not their VPC.
async fn serverless_caches(aws: &Clients) -> R<Vec<NetworkUser>> {
    let found = all!(aws.elasticache.describe_serverless_caches());
    if found.is_empty() {
        return Ok(vec![]);
    }
    let subnets = all!(aws.ec2.describe_subnets());
    Ok(found
        .iter()
        .map(|c| {
            let id = owned(c.serverless_cache_name());
            let own = subnets
                .iter()
                .find(|s| c.subnet_ids().iter().any(|x| s.subnet_id() == Some(x)));
            NetworkUser {
                kind: BlockerKind::ServerlessCache,
                description: format!("serverless cache {id}"),
                id,
                vpc_id: owned(own.and_then(|s| s.vpc_id())),
                subnet_ids: c.subnet_ids().to_vec(),
                group_ids: c.security_group_ids().to_vec(),
                database: None,
            }
        })
        .collect())
}

pub async fn network_users(aws: &Clients) -> R<Vec<NetworkUser>> {
    let (a, b, c, d) = tokio::try_join!(
        databases(aws),
        mount_targets(aws),
        gateway_attachments(aws),
        serverless_caches(aws)
    )?;
    Ok([a, b, c, d].concat())
}

pub async fn mount_target_groups(aws: &Clients, id: &str) -> R<Vec<String>> {
    let request = aws.efs.describe_mount_target_security_groups();
    let out = request
        .mount_target_id(id)
        .send()
        .await
        .map_err(aws_failure)?;
    Ok(out.security_groups().to_vec())
}
