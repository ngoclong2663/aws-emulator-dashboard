//! What each tagged resource is for the architecture designer, as the emulator says. Only the
//! kinds present are read. Mirrors `web/src/server/tags/design.ts`.

use std::collections::HashMap;

use aws_sdk_sqs::types::QueueAttributeName;
use futures::future::try_join_all;
use shared::aws::{Clients, aws_failure};

use super::{
    AwsTagStore,
    aws_diagram::{forwards_to, launch_template_of, records_of},
    aws_tags::distributions,
};
use crate::{
    domain::{
        TaggedResource,
        design::{DesignFact, DnsRecord, allow_statements, lifecycle_days, stream_mode},
        diagram::plain_dns,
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

/// The role in an instance profile; None when the profile is gone (a terminated instance still
/// names it after a destroy deleted it).
async fn role_of_profile(c: &Clients, name: &str) -> R<Option<String>> {
    match c
        .iam
        .get_instance_profile()
        .instance_profile_name(name)
        .send()
        .await
    {
        Ok(out) => Ok(out
            .instance_profile()
            .and_then(|p| p.roles().first())
            .map(|role| role.role_name().to_owned())),
        Err(e) => {
            let failure = aws_failure(e);
            if failure.code.as_deref() == Some("NoSuchEntity") {
                Ok(None)
            } else {
                Err(failure.into())
            }
        }
    }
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
                Some(profile) if !profile.is_empty() => role_of_profile(c, &profile).await?,
                _ => None,
            };
            let group = i
                .tags()
                .iter()
                .find(|t| t.key() == Some("aws:autoscaling:groupName"))
                .map(|t| text(t.value(), ""));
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
                    group,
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

async fn auto_scaling_groups(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.autoscaling.describe_auto_scaling_groups());
    let found = try_join_all(rs.iter().map(|r| {
        let all = &all;
        async move {
            let Some(g) = all
                .iter()
                .find(|g| g.auto_scaling_group_name() == Some(r.id.as_str()))
            else {
                return Ok::<_, TagsError>(None);
            };
            let (data, policies) = tokio::try_join!(launch_template_of(c, g), async {
                let out = c
                    .autoscaling
                    .describe_policies()
                    .set_auto_scaling_group_name(g.auto_scaling_group_name().map(str::to_owned))
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, TagsError>(out.scaling_policies().to_vec())
            })?;
            let ebs = data
                .as_ref()
                .and_then(|d| d.block_device_mappings().first())
                .and_then(|m| m.ebs());
            let profile = data
                .as_ref()
                .and_then(|d| d.iam_instance_profile())
                .and_then(|p| p.name().map(str::to_owned).or_else(|| last_part(p.arn())));
            let cpu = policies.iter().find(|p| {
                p.policy_type() == Some("TargetTrackingScaling")
                    && p.target_tracking_configuration()
                        .and_then(|t| t.predefined_metric_specification())
                        .and_then(|m| m.predefined_metric_type())
                        .map(|t| t.as_str())
                        == Some("ASGAverageCPUUtilization")
            });
            let role = match profile {
                Some(profile) if !profile.is_empty() => role_of_profile(c, &profile).await?,
                _ => None,
            };
            Ok(Some((
                r.arn.clone(),
                DesignFact::Group {
                    instance_type: text(
                        data.as_ref()
                            .and_then(|d| d.instance_type())
                            .map(|t| t.as_str()),
                        "",
                    ),
                    volume_gb: ebs.and_then(|e| e.volume_size()).map(i64::from),
                    volume_type: ebs
                        .and_then(|e| e.volume_type())
                        .map(|t| t.as_str().to_owned()),
                    min: i64::from(g.min_size().unwrap_or(0)),
                    max: i64::from(g.max_size().unwrap_or(0)),
                    desired: i64::from(g.desired_capacity().unwrap_or(0)),
                    cpu_target: cpu
                        .and_then(|p| p.target_tracking_configuration())
                        .and_then(|t| t.target_value()),
                    role,
                },
            )))
        }
    }))
    .await?;
    Ok(found.into_iter().flatten().collect())
}

async fn topics(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let out = c
            .sns
            .get_topic_attributes()
            .topic_arn(&r.arn)
            .send()
            .await
            .map_err(aws_failure)?;
        let fifo = out
            .attributes()
            .and_then(|a| a.get("FifoTopic"))
            .map(String::as_str)
            == Some("true");
        Ok::<_, TagsError>((r.arn.clone(), DesignFact::Topic { fifo }))
    }))
    .await
}

async fn cdns(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = distributions(c).await?;
    Ok(rs
        .iter()
        .filter_map(|r| {
            let d = all.iter().find(|d| d.id() == r.id)?;
            Some((
                r.arn.clone(),
                DesignFact::Cdn {
                    price_class: d.price_class().as_str().to_owned(),
                    domain_name: d.domain_name().to_owned(),
                },
            ))
        })
        .collect())
}

async fn zones(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let (zone, records) = tokio::try_join!(
            async {
                let call = c.route53.get_hosted_zone().id(&r.id).send();
                Ok::<_, TagsError>(call.await.map_err(aws_failure)?)
            },
            records_of(c, &r.id),
        )?;
        let records = records
            .iter()
            .filter(|x| x.r#type().as_str() == "A" && x.alias_target().is_some())
            .map(|x| DnsRecord {
                name: plain_dns(Some(x.name())),
                failover: x.failover().map(|f| f.as_str().to_owned()),
                weight: x.weight(),
            })
            .collect();
        Ok::<_, TagsError>((
            r.arn.clone(),
            DesignFact::Dns {
                domain: plain_dns(zone.hosted_zone().map(|z| z.name())),
                records,
            },
        ))
    }))
    .await
}

async fn apis(c: &Clients, rs: &[&TaggedResource]) -> R<Facts> {
    try_join_all(rs.iter().map(|r| async move {
        let (api, stage) = tokio::join!(
            c.apigateway.get_api().api_id(&r.id).send(),
            c.apigateway
                .get_stage()
                .api_id(&r.id)
                .stage_name("$default")
                .send(),
        );
        let api = api.map_err(aws_failure)?;
        // No $default stage: no throttling to read.
        let settings = stage.ok().and_then(|s| s.default_route_settings().cloned());
        Ok::<_, TagsError>((
            r.arn.clone(),
            DesignFact::Api {
                endpoint: text(api.api_endpoint(), ""),
                throttle_rate: settings.as_ref().and_then(|s| s.throttling_rate_limit()),
                throttle_burst: settings
                    .as_ref()
                    .and_then(|s| s.throttling_burst_limit())
                    .map(i64::from),
            },
        ))
    }))
    .await
}

/// Each file system's throughput mode and its first move to Infrequent Access.
pub(super) async fn file_systems_of(
    c: &Clients,
    rs: &[&TaggedResource],
) -> R<Vec<(String, String, Option<String>)>> {
    if rs.is_empty() {
        return Ok(Vec::new());
    }
    let all = all!(c.efs.describe_file_systems());
    let found = try_join_all(rs.iter().map(|r| {
        let all = &all;
        async move {
            let Some(f) = all.iter().find(|f| f.file_system_id() == r.id) else {
                return Ok::<_, TagsError>(None);
            };
            let out = c
                .efs
                .describe_lifecycle_configuration()
                .file_system_id(&r.id)
                .send()
                .await
                .map_err(aws_failure)?;
            let to_ia = out
                .lifecycle_policies()
                .iter()
                .find_map(|l| l.transition_to_ia())
                .map(|t| t.as_str().to_owned());
            let throughput = text(f.throughput_mode().map(|t| t.as_str()), "bursting");
            Ok(Some((r.arn.clone(), throughput, to_ia)))
        }
    }))
    .await?;
    Ok(found.into_iter().flatten().collect())
}

/// Each stream's mode ("on-demand" or "provisioned"), open shards (0 when on-demand) and
/// retention hours.
pub(super) async fn streams_of(
    c: &Clients,
    rs: &[&TaggedResource],
) -> R<Vec<(String, String, i64, i64)>> {
    try_join_all(rs.iter().map(|r| async move {
        let out = c
            .kinesis
            .describe_stream_summary()
            .stream_name(&r.id)
            .send()
            .await
            .map_err(aws_failure)?;
        let s = out.stream_description_summary();
        let mode = s
            .and_then(|s| s.stream_mode_details())
            .map(|m| m.stream_mode().as_str());
        let mode = stream_mode(mode);
        // AWS manages an on-demand stream's shards: the emulator's count isn't the design's.
        let shards = if mode == "on-demand" {
            0
        } else {
            s.map_or(0, |s| i64::from(s.open_shard_count()))
        };
        Ok::<_, TagsError>((
            r.arn.clone(),
            mode,
            shards,
            s.map_or(24, |s| i64::from(s.retention_period_hours())),
        ))
    }))
    .await
}

/// Whether each key rotates.
pub(super) async fn rotations_of(c: &Clients, rs: &[&TaggedResource]) -> R<Vec<(String, bool)>> {
    try_join_all(rs.iter().map(|r| async move {
        let out = c
            .kms
            .get_key_rotation_status()
            .key_id(&r.id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok::<_, TagsError>((r.arn.clone(), out.key_rotation_enabled()))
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
        let (asg, topic, cdn, zone, api) = (
            kinds("autoscaling", "auto-scaling-group"),
            kinds("sns", "topic"),
            kinds("cloudfront", "distribution"),
            kinds("route53", "hostedzone"),
            kinds("apigateway", "api"),
        );
        let (o, p, q, s, t) = tokio::try_join!(
            auto_scaling_groups(&c, &asg),
            topics(&c, &topic),
            cdns(&c, &cdn),
            zones(&c, &zone),
            apis(&c, &api),
        )?;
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
            let lifecycle_days = lifecycle_days(to_ia.as_deref());
            let fact = DesignFact::Efs {
                throughput,
                lifecycle_days,
            };
            (arn, fact)
        });
        let streams = streams
            .into_iter()
            .map(|(arn, mode, shards, retention_hours)| {
                let fact = DesignFact::Stream {
                    mode,
                    shards,
                    retention_hours,
                };
                (arn, fact)
            });
        let rotations = rotations
            .into_iter()
            .map(|(arn, rotation)| (arn, DesignFact::Key { rotation }));
        let m5: Facts = systems.chain(streams).chain(rotations).collect();
        let nats = kinds("ec2", "natgateway")
            .into_iter()
            .map(|r| (r.arn.clone(), DesignFact::Nat))
            .collect();
        Ok([
            a, b, d, e, f, g, h, i, j, k, l, m, n, o, p, q, s, t, m5, nats,
        ]
        .into_iter()
        .flatten()
        .collect())
    }
}
