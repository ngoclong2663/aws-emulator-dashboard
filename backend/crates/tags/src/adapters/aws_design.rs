//! What each tagged resource is for the architecture designer, as the emulator says. Only the
//! kinds present are read. Mirrors `web/src/server/tags/design.ts`.

use std::collections::HashMap;

use aws_sdk_sqs::types::QueueAttributeName;
use futures::future::try_join_all;
use shared::aws::{Clients, aws_failure};

use super::{AwsTagStore, aws_diagram::forwards_to};
use crate::{
    domain::{
        TaggedResource,
        design::{DesignFact, allow_statements},
    },
    error::TagsError,
};

type R<T> = Result<T, TagsError>;
type Facts = Vec<(String, DesignFact)>;

fn of<'a>(all: &'a [TaggedResource], service: &str, kind: &str) -> Vec<&'a TaggedResource> {
    all.iter()
        .filter(|r| r.service == service && r.kind == kind)
        .collect()
}

fn last_part(arn: Option<&str>) -> Option<String> {
    arn.and_then(|a| a.rsplit('/').next()).map(str::to_owned)
}

fn text(value: Option<&str>, fallback: &str) -> String {
    value.unwrap_or(fallback).to_owned()
}

async fn instances(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let (reservations, volumes) = tokio::try_join!(
        async { Ok::<_, TagsError>(all!(c.ec2.describe_instances())) },
        async { Ok::<_, TagsError>(all!(c.ec2.describe_volumes())) },
    )?;
    let all: Vec<_> = reservations
        .iter()
        .flat_map(|r| r.instances().iter().cloned())
        .collect();
    let found = try_join_all(rs.iter().map(|r| {
        let all = &all;
        let volumes = &volumes;
        async move {
            let Some(i) = all.iter().find(|i| i.instance_id() == Some(r.id.as_str())) else {
                return Ok::<_, TagsError>(None);
            };
            // The root volume: the one on the root device, else the first.
            let mappings = i.block_device_mappings();
            let mapping = mappings
                .iter()
                .find(|m| m.device_name().is_some() && m.device_name() == i.root_device_name())
                .or_else(|| mappings.first());
            let volume_id = mapping.and_then(|m| m.ebs()).and_then(|e| e.volume_id());
            let volume =
                volume_id.and_then(|id| volumes.iter().find(|v| v.volume_id() == Some(id)));
            let role = match last_part(i.iam_instance_profile().and_then(|p| p.arn())) {
                Some(profile) => match c
                    .iam
                    .get_instance_profile()
                    .instance_profile_name(profile)
                    .send()
                    .await
                {
                    Ok(out) => out
                        .instance_profile()
                        .and_then(|p| p.roles().first())
                        .map(|role| role.role_name().to_owned()),
                    Err(e) => {
                        let failure = aws_failure(e);
                        // A terminated instance still names its profile after a destroy deleted it.
                        if failure.code.as_deref() == Some("NoSuchEntity") {
                            None
                        } else {
                            return Err(failure.into());
                        }
                    }
                },
                None => None,
            };
            Ok(Some((
                r.arn.clone(),
                DesignFact::Instance {
                    instance_type: text(i.instance_type().map(|t| t.as_str()), ""),
                    state: text(i.state().and_then(|s| s.name()).map(|n| n.as_str()), ""),
                    public_ip: i.public_ip_address().is_some_and(|ip| !ip.is_empty()),
                    volume_gb: volume.and_then(|v| v.size()).map(i64::from),
                    volume_type: volume
                        .and_then(|v| v.volume_type())
                        .map(|t| t.as_str().to_owned()),
                    role,
                },
            )))
        }
    }))
    .await?;
    Ok(found.into_iter().flatten().collect())
}

async fn balancers(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.elb.describe_load_balancers());
    let found = try_join_all(rs.iter().map(|r| {
        let all = &all;
        async move {
            let Some(lb) = all
                .iter()
                .find(|l| l.load_balancer_arn() == Some(r.arn.as_str()))
            else {
                return Ok::<_, TagsError>(None);
            };
            let listeners = all!(c.elb.describe_listeners().load_balancer_arn(&r.arn));
            let mut ports: Vec<i64> = listeners
                .iter()
                .filter_map(|l| l.port())
                .filter(|p| *p != 0)
                .map(i64::from)
                .collect();
            ports.sort_unstable();
            Ok(Some((
                r.arn.clone(),
                DesignFact::Balancer {
                    balancer_type: text(lb.r#type().map(|t| t.as_str()), "application"),
                    scheme: text(lb.scheme().map(|s| s.as_str()), "internet-facing"),
                    dns_name: text(lb.dns_name(), ""),
                    ports,
                },
            )))
        }
    }))
    .await?;
    Ok(found.into_iter().flatten().collect())
}

async fn target_groups(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.elb.describe_target_groups());
    let mine: Vec<_> = all
        .iter()
        .filter(|t| {
            rs.iter()
                .any(|r| t.target_group_arn() == Some(r.arn.as_str()))
        })
        .collect();
    // The lowest priority of the listener rules (not the default) that forward to each group.
    let mut balancers: Vec<&str> = mine
        .iter()
        .flat_map(|t| t.load_balancer_arns().iter().map(String::as_str))
        .collect();
    balancers.sort_unstable();
    balancers.dedup();
    let rules = try_join_all(balancers.into_iter().map(|lb| async move {
        let listeners = all!(c.elb.describe_listeners().load_balancer_arn(lb));
        let rules = try_join_all(listeners.iter().map(|l| async move {
            let listener = l.listener_arn().unwrap_or_default();
            Ok::<_, TagsError>(all!(c.elb.describe_rules().listener_arn(listener)))
        }))
        .await?;
        Ok::<_, TagsError>(rules.concat())
    }))
    .await?;
    let mut priority: HashMap<String, i64> = HashMap::new();
    for rule in rules.iter().flatten() {
        if rule.is_default() == Some(true) {
            continue;
        }
        let Some(p) = rule.priority().and_then(|p| p.parse::<i64>().ok()) else {
            continue;
        };
        for tg in forwards_to(rule.actions()) {
            let best = priority.entry(tg).or_insert(p);
            *best = (*best).min(p);
        }
    }
    Ok(mine
        .into_iter()
        .map(|tg| {
            let arn = tg.target_group_arn().unwrap_or_default().to_owned();
            let fact = DesignFact::Targetgroup {
                target_type: text(tg.target_type().map(|t| t.as_str()), "instance"),
                port: tg.port().map(i64::from),
                priority: priority.get(&arn).copied(),
            };
            (arn, fact)
        })
        .collect())
}

async fn databases(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.rds.describe_db_instances());
    Ok(rs
        .iter()
        .filter_map(|r| {
            let d = all
                .iter()
                .find(|d| d.db_instance_arn() == Some(r.arn.as_str()))?;
            Some((
                r.arn.clone(),
                DesignFact::Database {
                    engine: text(d.engine(), ""),
                    instance_class: text(d.db_instance_class(), ""),
                    storage_gb: i64::from(d.allocated_storage().unwrap_or(0)),
                    multi_az: d.multi_az().unwrap_or(false),
                    address: d.endpoint().and_then(|e| e.address()).map(str::to_owned),
                },
            ))
        })
        .collect())
}

async fn caches(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.elasticache.describe_replication_groups());
    Ok(rs
        .iter()
        .filter_map(|r| {
            let g = all.iter().find(|g| g.arn() == Some(r.arn.as_str()))?;
            Some((
                r.arn.clone(),
                DesignFact::Cache {
                    engine: text(g.engine(), "redis"),
                    node_type: text(g.cache_node_type(), ""),
                    nodes: (g.member_clusters().len() as i64).max(1),
                    address: g
                        .node_groups()
                        .first()
                        .and_then(|n| n.primary_endpoint())
                        .and_then(|e| e.address())
                        .map(str::to_owned),
                },
            ))
        })
        .collect())
}

async fn buckets(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let out =
            c.s3.get_bucket_versioning()
                .bucket(&r.id)
                .send()
                .await
                .map_err(aws_failure)?;
        let versioning = out.status().map(|s| s.as_str()) == Some("Enabled");
        Ok::<_, TagsError>((r.arn.clone(), DesignFact::Bucket { versioning }))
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
        let key = |kind: &str| {
            t.map(|t| t.key_schema())
                .unwrap_or_default()
                .iter()
                .find(|k| k.key_type().as_str() == kind)
                .map(|k| k.attribute_name().to_owned())
        };
        let throughput = t.and_then(|t| t.provisioned_throughput());
        Ok::<_, TagsError>((
            r.arn.clone(),
            DesignFact::Table {
                partition_key: key("HASH").unwrap_or_default(),
                sort_key: key("RANGE"),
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

async fn queues(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let url = c
            .sqs
            .get_queue_url()
            .queue_name(&r.id)
            .send()
            .await
            .map_err(aws_failure)?
            .queue_url()
            .unwrap_or_default()
            .to_owned();
        let out = c
            .sqs
            .get_queue_attributes()
            .queue_url(&url)
            .attribute_names(QueueAttributeName::FifoQueue)
            .attribute_names(QueueAttributeName::RedrivePolicy)
            .send()
            .await
            .map_err(aws_failure)?;
        let attribute = |name: QueueAttributeName| out.attributes().and_then(|a| a.get(&name));
        let dead_letter_arn = attribute(QueueAttributeName::RedrivePolicy)
            .and_then(|p| serde_json::from_str::<serde_json::Value>(p).ok())
            .and_then(|p| {
                p.get("deadLetterTargetArn")
                    .and_then(|v| v.as_str())
                    .map(str::to_owned)
            });
        Ok::<_, TagsError>((
            r.arn.clone(),
            DesignFact::Queue {
                fifo: attribute(QueueAttributeName::FifoQueue).map(String::as_str) == Some("true"),
                url,
                dead_letter_arn,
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
    Ok(rs
        .iter()
        .filter_map(|r| {
            let f = all
                .iter()
                .find(|f| f.function_name() == Some(r.id.as_str()))?;
            Some((
                r.arn.clone(),
                DesignFact::Function {
                    runtime: f.runtime().map(|v| v.as_str().to_owned()),
                    memory_mb: i64::from(f.memory_size().unwrap_or(128)),
                    in_vpc: f.vpc_config().is_some_and(|v| !v.subnet_ids().is_empty()),
                    role: last_part(f.role()),
                },
            ))
        })
        .collect())
}

async fn rules(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        // rule/name is on the default bus, rule/bus/name on a bus of its own.
        let (bus, name) = r.id.rsplit_once('/').unwrap_or(("default", r.id.as_str()));
        let out = c
            .eventbridge
            .describe_rule()
            .name(name)
            .event_bus_name(bus)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok::<_, TagsError>((
            r.arn.clone(),
            DesignFact::Rule {
                pattern: out.event_pattern().map(str::to_owned),
            },
        ))
    }))
    .await
}

async fn parameters(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    // GetParameters takes 10 names at a time. SecureString values aren't read.
    let pages = try_join_all(rs.chunks(10).map(|chunk| async move {
        let names = chunk.iter().map(|r| r.id.clone()).collect();
        let out = c
            .ssm
            .get_parameters()
            .set_names(Some(names))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok::<_, TagsError>(
            out.parameters()
                .iter()
                .filter_map(|p| {
                    let r = chunk.iter().find(|r| Some(r.id.as_str()) == p.name())?;
                    let kind = text(p.r#type().map(|t| t.as_str()), "String");
                    let value = (kind != "SecureString").then(|| text(p.value(), ""));
                    Some((
                        r.arn.clone(),
                        DesignFact::Parameter {
                            path: text(p.name(), &r.id),
                            kind,
                            value,
                        },
                    ))
                })
                .collect::<Facts>(),
        )
    }))
    .await?;
    Ok(pages.into_iter().flatten().collect())
}

async fn secrets(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let pages = c
        .secrets
        .list_secrets()
        .into_paginator()
        .send()
        .collect::<Result<Vec<_>, _>>()
        .await
        .map_err(aws_failure)?;
    let all: Vec<_> = pages.iter().flat_map(|p| p.secret_list()).collect();
    Ok(rs
        .iter()
        .filter_map(|r| {
            let s = all.iter().find(|s| s.arn() == Some(r.arn.as_str()))?;
            Some((
                r.arn.clone(),
                DesignFact::Secret {
                    name: text(s.name(), &r.id),
                },
            ))
        })
        .collect())
}

async fn roles(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let pages = c
            .iam
            .list_role_policies()
            .role_name(&r.id)
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        let mut names: Vec<String> = pages
            .iter()
            .flat_map(|p| p.policy_names().iter().cloned())
            .collect();
        names.sort();
        let documents = try_join_all(names.iter().map(|name| async move {
            let out = c
                .iam
                .get_role_policy()
                .role_name(&r.id)
                .policy_name(name)
                .send()
                .await
                .map_err(aws_failure)?;
            Ok::<_, TagsError>(out.policy_document().to_owned())
        }))
        .await?;
        let statements = documents.iter().flat_map(|d| allow_statements(d)).collect();
        Ok::<_, TagsError>((r.arn.clone(), DesignFact::Role { statements }))
    }))
    .await
}

impl AwsTagStore {
    pub(super) async fn read_design_facts(
        &self,
        all: &[TaggedResource],
    ) -> R<HashMap<String, DesignFact>> {
        let c = self.clients().await?;
        let kinds = |service, kind| of(all, service, kind);
        let (instance, balancer, group, database, cache, bucket, table) = (
            kinds("ec2", "instance"),
            kinds("elasticloadbalancing", "loadbalancer"),
            kinds("elasticloadbalancing", "targetgroup"),
            kinds("rds", "db"),
            kinds("elasticache", "replicationgroup"),
            kinds("s3", "bucket"),
            kinds("dynamodb", "table"),
        );
        let (queue, function, rule, parameter, secret, role) = (
            kinds("sqs", "queue"),
            kinds("lambda", "function"),
            kinds("events", "rule"),
            kinds("ssm", "parameter"),
            kinds("secretsmanager", "secret"),
            kinds("iam", "role"),
        );
        let (a, b, d, e, f, g, h) = tokio::try_join!(
            instances(&c, &instance),
            balancers(&c, &balancer),
            target_groups(&c, &group),
            databases(&c, &database),
            caches(&c, &cache),
            buckets(&c, &bucket),
            tables(&c, &table),
        )?;
        let (i, j, k, l, m, n) = tokio::try_join!(
            queues(&c, &queue),
            functions(&c, &function),
            rules(&c, &rule),
            parameters(&c, &parameter),
            secrets(&c, &secret),
            roles(&c, &role),
        )?;
        Ok([a, b, d, e, f, g, h, i, j, k, l, m, n]
            .into_iter()
            .flatten()
            .collect())
    }
}
