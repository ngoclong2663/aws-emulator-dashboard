use aws_sdk_elasticache::types::CacheCluster;
use shared::aws::{Clients, aws_failure};

use crate::{
    domain::{Cache, CacheKind},
    error::VpcError,
};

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

/// Nodes of replication groups are left out: they show inside their group.
pub async fn caches(aws: &Clients) -> Result<Vec<Cache>, VpcError> {
    let client = &aws.elasticache;
    let groups = all!(client.describe_replication_groups());
    let clusters = all!(client.describe_cache_clusters());
    let serverless = all!(client.describe_serverless_caches());
    let networks = all!(client.describe_cache_subnet_groups());
    // The VPC and the subnets of a cluster's subnet group.
    let network = |c: Option<&CacheCluster>| {
        let name = c.and_then(|c| c.cache_subnet_group_name());
        let group = networks
            .iter()
            .find(|g| name.is_some() && g.cache_subnet_group_name() == name);
        let subnets = group.map(|g| g.subnets()).unwrap_or_default();
        (
            owned(group.and_then(|g| g.vpc_id())),
            subnets
                .iter()
                .map(|s| owned(s.subnet_identifier()))
                .collect::<Vec<_>>(),
        )
    };
    let mut found = Vec::new();
    for g in &groups {
        let own = clusters
            .iter()
            .filter(|c| c.replication_group_id() == g.replication_group_id());
        let (vpc_id, subnet_ids) = network(own.min_by_key(|c| c.cache_cluster_id()));
        found.push(Cache {
            id: owned(g.replication_group_id()),
            kind: CacheKind::Group,
            engine: owned(g.engine()),
            status: owned(g.status()),
            subnet_ids,
            vpc_id,
            member_ids: g.member_clusters().to_vec(),
        });
    }
    for c in &clusters {
        if c.replication_group_id().is_some_and(|id| !id.is_empty()) {
            continue;
        }
        let (vpc_id, subnet_ids) = network(Some(c));
        found.push(Cache {
            id: owned(c.cache_cluster_id()),
            kind: CacheKind::Cluster,
            engine: owned(c.engine()),
            status: owned(c.cache_cluster_status()),
            subnet_ids,
            vpc_id,
            member_ids: vec![owned(c.cache_cluster_id())],
        });
    }
    found.extend(serverless.iter().map(|c| Cache {
        id: owned(c.serverless_cache_name()),
        kind: CacheKind::Serverless,
        engine: owned(c.engine()),
        status: owned(c.status()),
        subnet_ids: c.subnet_ids().to_vec(),
        vpc_id: String::new(),
        member_ids: vec![],
    }));
    Ok(found)
}
