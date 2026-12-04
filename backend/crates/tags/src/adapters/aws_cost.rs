//! What each tagged resource is, as far as its price goes, as the emulator says. Only the kinds
//! present are read.

use std::collections::{HashMap, HashSet};

use futures::future::try_join_all;
use shared::aws::{Clients, aws_failure};

use super::{
    AwsTagStore,
    aws_design::{file_systems_of, rotations_of, streams_of},
    aws_tags::distributions,
};
use crate::{
    domain::{TaggedResource, cost::CostFact},
    error::TagsError,
};

type R<T> = Result<T, TagsError>;
type Facts = Vec<(String, CostFact)>;

fn of<'a>(all: &'a [TaggedResource], service: &str, kind: &str) -> Vec<&'a TaggedResource> {
    all.iter()
        .filter(|r| r.service == service && r.kind == kind)
        .collect()
}

/// Each resource with what its service says of it, matched by ID (or ARN when `by_arn`).
fn matched<T>(
    resources: &[&TaggedResource],
    items: &[T],
    id_of: impl Fn(&T) -> Option<&str>,
    fact_of: impl Fn(&T) -> CostFact,
    by_arn: bool,
) -> Facts {
    let by_id: HashMap<&str, &T> = items
        .iter()
        .filter_map(|item| id_of(item).map(|id| (id, item)))
        .collect();
    resources
        .iter()
        .filter_map(|r| {
            let key = if by_arn { &r.arn } else { &r.id };
            by_id
                .get(key.as_str())
                .map(|item| (r.arn.clone(), fact_of(item)))
        })
        .collect()
}

fn text(value: Option<&str>, fallback: &str) -> String {
    value.unwrap_or(fallback).to_owned()
}

async fn instances(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let (reservations, addresses) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(c.ec2.describe_instances())) },
        async {
            Ok::<_, TagsError>(
                c.ec2
                    .describe_addresses()
                    .send()
                    .await
                    .map_err(aws_failure)?,
            )
        },
    )?;
    // An Elastic IP is charged as its own resource.
    let elastic: HashSet<&str> = addresses
        .addresses()
        .iter()
        .filter_map(|a| a.public_ip())
        .collect();
    let all: Vec<_> = reservations
        .iter()
        .flat_map(|r| r.instances().iter().cloned())
        .collect();
    Ok(matched(
        rs,
        &all,
        |i| i.instance_id(),
        |i| {
            let state = i.state().and_then(|s| s.name()).map(|n| n.as_str());
            let tenancy = match i.placement().and_then(|p| p.tenancy()).map(|t| t.as_str()) {
                Some("dedicated") => "Dedicated",
                Some("host") => "Host",
                _ => "Shared",
            };
            let windows = i
                .platform()
                .is_some_and(|p| p.as_str().eq_ignore_ascii_case("windows"));
            CostFact::Instance {
                instance_type: text(i.instance_type().map(|t| t.as_str()), ""),
                platform: if windows { "Windows" } else { "Linux" }.to_owned(),
                tenancy: tenancy.to_owned(),
                running: matches!(state, Some("running" | "pending")),
                public_ip: i
                    .public_ip_address()
                    .is_some_and(|ip| !ip.is_empty() && !elastic.contains(ip)),
            }
        },
        false,
    ))
}

async fn volumes(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.ec2.describe_volumes());
    Ok(matched(
        rs,
        &all,
        |v| v.volume_id(),
        |v| CostFact::Volume {
            size_gb: i64::from(v.size().unwrap_or(0)),
            volume_type: text(v.volume_type().map(|t| t.as_str()), "gp2"),
        },
        false,
    ))
}

async fn balancers(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.elb.describe_load_balancers());
    Ok(matched(
        rs,
        &all,
        |l| l.load_balancer_arn(),
        |l| {
            let balancer_type = text(l.r#type().map(|t| t.as_str()), "application");
            let exposed = l.scheme().map(|s| s.as_str()) == Some("internet-facing")
                && balancer_type != "gateway";
            let zones = i64::try_from(l.availability_zones().len()).unwrap_or(0);
            CostFact::Balancer {
                balancer_type,
                public_zones: if exposed { zones } else { 0 },
            }
        },
        true,
    ))
}

async fn databases(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.rds.describe_db_instances());
    Ok(matched(
        rs,
        &all,
        |d| d.db_instance_arn(),
        |d| CostFact::Database {
            instance_class: text(d.db_instance_class(), ""),
            engine: text(d.engine(), ""),
            multi_az: d.multi_az().unwrap_or(false),
            storage_gb: i64::from(d.allocated_storage().unwrap_or(0)),
            storage_type: text(d.storage_type(), "gp2"),
        },
        true,
    ))
}

async fn caches(c: &Clients, groups: &[&TaggedResource], clusters: &[&TaggedResource]) -> R<Facts> {
    let client = &c.elasticache;
    let mut facts = Vec::new();
    if !groups.is_empty() {
        let all = all!(client.describe_replication_groups());
        facts.extend(matched(
            groups,
            &all,
            |g| g.arn(),
            |g| CostFact::Cache {
                node_type: text(g.cache_node_type(), ""),
                engine: text(g.engine(), "redis"),
                nodes: i64::try_from(g.member_clusters().len()).unwrap_or(1).max(1),
            },
            true,
        ));
    }
    if !clusters.is_empty() {
        let all = all!(client.describe_cache_clusters());
        facts.extend(matched(
            clusters,
            &all,
            |k| k.arn(),
            |k| CostFact::Cache {
                node_type: text(k.cache_node_type(), ""),
                engine: text(k.engine(), "redis"),
                nodes: i64::from(k.num_cache_nodes().unwrap_or(1)),
            },
            true,
        ));
    }
    Ok(facts)
}

async fn buckets(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let pages =
            c.s3.list_objects_v2()
                .bucket(&r.id)
                .into_paginator()
                .send()
                .collect::<Result<Vec<_>, _>>()
                .await
                .map_err(aws_failure)?;
        let bytes = pages
            .iter()
            .flat_map(|p| p.contents())
            .map(|o| o.size().unwrap_or(0))
            .sum();
        Ok::<_, TagsError>((r.arn.clone(), CostFact::Bucket { bytes }))
    }))
    .await
}

async fn tables(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let out = c
            .dynamodb
            .describe_table()
            .table_name(&r.id)
            .send()
            .await
            .map_err(aws_failure)?;
        let t = out.table();
        let throughput = t.and_then(|t| t.provisioned_throughput());
        Ok::<_, TagsError>((
            r.arn.clone(),
            CostFact::Table {
                bytes: t.and_then(|t| t.table_size_bytes()).unwrap_or(0),
                on_demand: t
                    .and_then(|t| t.billing_mode_summary())
                    .and_then(|b| b.billing_mode())
                    .map(|m| m.as_str())
                    == Some("PAY_PER_REQUEST"),
                read: throughput
                    .and_then(|p| p.read_capacity_units())
                    .unwrap_or(0),
                write: throughput
                    .and_then(|p| p.write_capacity_units())
                    .unwrap_or(0),
            },
        ))
    }))
    .await
}

async fn functions(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.lambda.list_functions());
    Ok(matched(
        rs,
        &all,
        |f| f.function_name(),
        |f| CostFact::Function {
            arm: f.architectures().first().map(|a| a.as_str()) == Some("arm64"),
            memory_mb: i64::from(f.memory_size().unwrap_or(128)),
        },
        false,
    ))
}

async fn parameters(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let pages = c
        .ssm
        .describe_parameters()
        .into_paginator()
        .send()
        .collect::<Result<Vec<_>, _>>()
        .await
        .map_err(aws_failure)?;
    let all: Vec<_> = pages
        .iter()
        .flat_map(|p| p.parameters().iter().cloned())
        .collect();
    Ok(matched(
        rs,
        &all,
        |p| p.name(),
        |p| CostFact::Parameter {
            advanced: p.tier().map(|t| t.as_str()) == Some("Advanced"),
        },
        false,
    ))
}

async fn cdns(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = distributions(c).await?;
    Ok(matched(
        rs,
        &all,
        |d| Some(d.id()),
        |d| CostFact::Cdn {
            price_class: d.price_class().as_str().to_owned(),
        },
        false,
    ))
}

/// Facts known from the ARN alone.
fn from_arns(all: &[TaggedResource]) -> Facts {
    all.iter()
        .filter_map(|r| {
            let fact = match (r.service.as_str(), r.kind.as_str()) {
                ("ec2", "natgateway") => CostFact::Nat,
                ("ec2", "elastic-ip") => CostFact::Address,
                ("elasticache", "serverlesscache") => CostFact::ServerlessCache,
                ("sqs", "queue") => CostFact::Queue {
                    fifo: r.id.ends_with(".fifo"),
                },
                ("events", "event-bus") => CostFact::Bus,
                ("secretsmanager", "secret") => CostFact::Secret,
                ("sns", "topic") => CostFact::Topic {
                    fifo: r.id.ends_with(".fifo"),
                },
                ("route53", "hostedzone") => CostFact::Dns,
                ("apigateway", "api") => CostFact::Api,
                _ => return None,
            };
            Some((r.arn.clone(), fact))
        })
        .collect()
}

impl AwsTagStore {
    pub(super) async fn read_cost_facts(
        &self,
        all: &[TaggedResource],
    ) -> R<HashMap<String, CostFact>> {
        let c = self.clients().await?;
        let kinds = |service, kind| of(all, service, kind);
        let (instance, volume, balancer, database) = (
            kinds("ec2", "instance"),
            kinds("ec2", "volume"),
            kinds("elasticloadbalancing", "loadbalancer"),
            kinds("rds", "db"),
        );
        let distribution = kinds("cloudfront", "distribution");
        let (group, cluster, bucket, table, function, parameter) = (
            kinds("elasticache", "replicationgroup"),
            kinds("elasticache", "cluster"),
            kinds("s3", "bucket"),
            kinds("dynamodb", "table"),
            kinds("lambda", "function"),
            kinds("ssm", "parameter"),
        );
        let lists = tokio::try_join!(
            instances(&c, &instance),
            volumes(&c, &volume),
            balancers(&c, &balancer),
            databases(&c, &database),
            caches(&c, &group, &cluster),
            buckets(&c, &bucket),
            tables(&c, &table),
            functions(&c, &function),
            parameters(&c, &parameter),
            cdns(&c, &distribution),
        )?;
        let (a, b, d, e, f, g, h, i, j, k) = lists;
        let (efs, stream, key) = (
            kinds("elasticfilesystem", "file-system"),
            kinds("kinesis", "stream"),
            kinds("kms", "key"),
        );
        let (systems, streams, rotations) = tokio::try_join!(
            file_systems_of(&c, &efs),
            streams_of(&c, &stream),
            rotations_of(&c, &key),
        )?;
        let systems = systems.into_iter().map(|(arn, throughput, to_ia)| {
            let fact = CostFact::Efs {
                throughput,
                infrequent_access: to_ia.is_some(),
            };
            (arn, fact)
        });
        let streams = streams
            .into_iter()
            .map(|(arn, mode, shards, retention_hours)| {
                let fact = CostFact::Stream {
                    mode,
                    shards,
                    retention_hours,
                };
                (arn, fact)
            });
        let rotations = rotations
            .into_iter()
            .map(|(arn, rotation)| (arn, CostFact::Key { rotation }));
        let m5: Facts = systems.chain(streams).chain(rotations).collect();
        Ok([from_arns(all), a, b, d, e, f, g, h, i, j, k, m5]
            .into_iter()
            .flatten()
            .collect())
    }
}
