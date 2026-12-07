use std::{
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use async_trait::async_trait;
use aws_sdk_cloudwatch::types::{Dimension, Metric, MetricDataQuery, MetricStat, ScanBy};
use aws_sdk_route53::types::{
    AliasTarget, Change as AwsChange, ChangeAction as AwsAction, ChangeBatch, GeoLocation,
    HealthCheck as AwsHealthCheck, HealthCheckConfig, HealthCheckType, ResourceRecord,
    ResourceRecordSet, ResourceRecordSetFailover, ResourceRecordSetRegion, RrType, Tag as AwsTag,
    TagResourceType,
};
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        Change, ChangeAction, EmulatorAnswer, NewHealthCheck, RawAlias, RawBalancer,
        RawDistribution, RawGeo, RawHealthCheck, RawObservation, RawRecord, RawZone, RecordInput,
        Tag, ZoneInfo, rules,
    },
    error::Route53Error,
    ports::out::ZoneStore,
};

type R<T> = Result<T, Route53Error>;

const HOUR: Duration = Duration::from_secs(3600);
const MINUTE: Duration = Duration::from_secs(60);

/// [`ZoneStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsZoneStore {
    aws: AwsClients,
}

impl AwsZoneStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> Option<String> {
    value.map(str::to_owned)
}

/// Every page of a call with an SDK paginator.
macro_rules! paginated {
    ($request:expr) => {
        $request
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

fn raw_zone(z: &aws_sdk_route53::types::HostedZone) -> RawZone {
    RawZone {
        id: z.id().to_owned(),
        name: z.name().to_owned(),
        private: z.config().is_some_and(|c| c.private_zone()),
        record_count: z.resource_record_set_count().unwrap_or(0),
        comment: z
            .config()
            .and_then(|c| c.comment())
            .unwrap_or_default()
            .to_owned(),
    }
}

fn raw_record(r: &ResourceRecordSet) -> RawRecord {
    RawRecord {
        name: r.name().to_owned(),
        kind: r.r#type().as_str().to_owned(),
        ttl: r.ttl(),
        values: r
            .resource_records()
            .iter()
            .map(|v| v.value().to_owned())
            .collect(),
        alias: r.alias_target().map(|a| RawAlias {
            dns_name: a.dns_name().to_owned(),
            zone_id: a.hosted_zone_id().to_owned(),
            evaluate_health: a.evaluate_target_health(),
        }),
        set_id: owned(r.set_identifier()),
        weight: r.weight(),
        failover: r.failover().map(|f| f.as_str().to_owned()),
        region: r.region().map(|x| x.as_str().to_owned()),
        geo: r.geo_location().map(|g| RawGeo {
            continent: owned(g.continent_code()),
            country: owned(g.country_code()),
            subdivision: owned(g.subdivision_code()),
        }),
        geoproximity: r.geo_proximity_location().map(|g| owned(g.aws_region())),
        multivalue: r.multi_value_answer() == Some(true),
        cidr: r.cidr_routing_config().is_some(),
        health_check_id: owned(r.health_check_id()),
    }
}

fn raw_check(h: &AwsHealthCheck) -> RawHealthCheck {
    let Some(c) = h.health_check_config() else {
        return RawHealthCheck {
            id: h.id().to_owned(),
            ..Default::default()
        };
    };
    RawHealthCheck {
        id: h.id().to_owned(),
        kind: c.r#type().as_str().to_owned(),
        ip: owned(c.ip_address()),
        domain: owned(c.fully_qualified_domain_name()),
        port: c.port(),
        path: owned(c.resource_path()),
        interval: c.request_interval(),
        failure_threshold: c.failure_threshold(),
        children: c.child_health_checks().to_vec(),
        health_threshold: c.health_threshold(),
        inverted: c.inverted(),
        disabled: c.disabled(),
        alarm: c.alarm_identifier().map(|a| a.name().to_owned()),
    }
}

fn tags_of(tags: &[AwsTag]) -> Vec<Tag> {
    tags.iter()
        .map(|t| Tag {
            key: t.key().unwrap_or_default().to_owned(),
            value: t.value().unwrap_or_default().to_owned(),
        })
        .collect()
}

fn build_error(e: impl std::fmt::Display) -> Route53Error {
    Route53Error::Internal(e.to_string())
}

/// The record set for a change, as `setOf` makes it.
fn record_set(r: &RecordInput) -> R<ResourceRecordSet> {
    let mut b = ResourceRecordSet::builder()
        .name(&r.name)
        .r#type(RrType::from(r.kind.as_str()));
    if let Some(a) = &r.alias {
        let target = AliasTarget::builder()
            .dns_name(&a.dns_name)
            .hosted_zone_id(&a.zone_id)
            .evaluate_target_health(a.evaluate_health)
            .build()
            .map_err(build_error)?;
        b = b.alias_target(target);
    } else {
        b = b.set_ttl(r.ttl);
        for v in &r.values {
            b = b.resource_records(
                ResourceRecord::builder()
                    .value(v)
                    .build()
                    .map_err(build_error)?,
            );
        }
    }
    let policy = r.policy.as_str();
    if policy != "simple" {
        b = b.set_set_identifier(r.set_id.clone());
    }
    match policy {
        "weighted" => b = b.set_weight(r.weight),
        "latency" => {
            b = b.set_region(r.region.as_deref().map(ResourceRecordSetRegion::from));
        }
        "failover" => {
            b = b.set_failover(r.failover.as_deref().map(ResourceRecordSetFailover::from));
        }
        "geolocation" => {
            let (continent, country, subdivision) = rules::geo_of(r.location.as_deref());
            let geo = GeoLocation::builder()
                .set_continent_code(continent)
                .set_country_code(country)
                .set_subdivision_code(subdivision)
                .build();
            b = b.geo_location(geo);
        }
        "multivalue" => b = b.multi_value_answer(true),
        _ => {}
    }
    if let Some(id) = &r.health_check_id {
        b = b.health_check_id(id);
    }
    b.build().map_err(build_error)
}

/// A caller reference no other request has used.
fn caller_reference() -> String {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("console-{nanos}-{}", COUNT.fetch_add(1, Ordering::Relaxed))
}

#[async_trait]
impl ZoneStore for AwsZoneStore {
    async fn zones(&self) -> R<Vec<RawZone>> {
        let c = self.aws.get().await?;
        let pages = paginated!(c.route53.list_hosted_zones());
        Ok(pages
            .iter()
            .flat_map(|p| p.hosted_zones())
            .map(raw_zone)
            .collect())
    }

    async fn zone(&self, id: &str) -> R<Option<ZoneInfo>> {
        let c = self.aws.get().await?;
        let out = c
            .route53
            .get_hosted_zone()
            .id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.hosted_zone().map(|z| ZoneInfo {
            zone: raw_zone(z),
            name_servers: out
                .delegation_set()
                .map(|d| d.name_servers().to_vec())
                .unwrap_or_default(),
            vpcs: out
                .vpcs()
                .iter()
                .map(|v| {
                    let region = v.vpc_region().map(|r| r.as_str()).unwrap_or_default();
                    (region.to_owned(), v.vpc_id().unwrap_or_default().to_owned())
                })
                .collect(),
        }))
    }

    async fn records(&self, zone_id: &str) -> R<Vec<RawRecord>> {
        let c = self.aws.get().await?;
        let mut all = Vec::new();
        let mut next: (Option<String>, Option<RrType>, Option<String>) = (None, None, None);
        loop {
            let out = c
                .route53
                .list_resource_record_sets()
                .hosted_zone_id(zone_id)
                .set_start_record_name(next.0)
                .set_start_record_type(next.1)
                .set_start_record_identifier(next.2)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(out.resource_record_sets().iter().map(raw_record));
            if !out.is_truncated() {
                return Ok(all);
            }
            next = (
                owned(out.next_record_name()),
                out.next_record_type().cloned(),
                owned(out.next_record_identifier()),
            );
        }
    }

    async fn zone_tags(&self, zone_id: &str) -> R<Vec<Tag>> {
        let c = self.aws.get().await?;
        let out = c
            .route53
            .list_tags_for_resource()
            .resource_type(TagResourceType::Hostedzone)
            .resource_id(zone_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .resource_tag_set()
            .map(|s| tags_of(s.tags()))
            .unwrap_or_default())
    }

    async fn distributions(&self) -> Vec<RawDistribution> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let pages = c
            .cloudfront
            .list_distributions()
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await;
        let Ok(pages) = pages else {
            return vec![];
        };
        pages
            .iter()
            .filter_map(|p| p.distribution_list())
            .flat_map(|l| l.items())
            .map(|d| RawDistribution {
                id: d.id().to_owned(),
                domain: d.domain_name().to_owned(),
            })
            .collect()
    }

    async fn balancers(&self) -> Vec<RawBalancer> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let pages = c
            .elb
            .describe_load_balancers()
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await;
        let Ok(pages) = pages else {
            return vec![];
        };
        let text = |v: Option<&str>| v.unwrap_or_default().to_owned();
        pages
            .iter()
            .flat_map(|p| p.load_balancers())
            .map(|b| RawBalancer {
                name: text(b.load_balancer_name()),
                dns_name: text(b.dns_name()),
                zone_id: text(b.canonical_hosted_zone_id()),
                arn: text(b.load_balancer_arn()),
            })
            .collect()
    }

    async fn test_dns(&self, zone_id: &str, name: &str, kind: &str) -> R<EmulatorAnswer> {
        let c = self.aws.get().await?;
        let out = c
            .route53
            .test_dns_answer()
            .hosted_zone_id(zone_id)
            .record_name(name)
            .record_type(RrType::from(kind))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(EmulatorAnswer {
            code: out.response_code().to_owned(),
            values: out.record_data().to_vec(),
            name_server: Some(out.nameserver().to_owned()),
        })
    }

    async fn health_checks(&self) -> R<Vec<RawHealthCheck>> {
        let c = self.aws.get().await?;
        let pages = paginated!(c.route53.list_health_checks());
        Ok(pages
            .iter()
            .flat_map(|p| p.health_checks())
            .map(raw_check)
            .collect())
    }

    async fn health_check(&self, id: &str) -> R<Option<RawHealthCheck>> {
        let c = self.aws.get().await?;
        let out = c
            .route53
            .get_health_check()
            .health_check_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.health_check().map(raw_check))
    }

    async fn observations(&self, id: &str) -> Vec<RawObservation> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let call = c.route53.get_health_check_status().health_check_id(id);
        let Ok(out) = call.send().await else {
            return vec![];
        };
        out.health_check_observations()
            .iter()
            .map(|o| RawObservation {
                region: o.region().map(|r| r.as_str().to_owned()),
                ip: owned(o.ip_address()),
                status: o.status_report().and_then(|s| owned(s.status())),
                checked_at: o
                    .status_report()
                    .and_then(|s| s.checked_time())
                    .map(|d| iso_from_nanos(d.as_nanos())),
            })
            .collect()
    }

    async fn health_tags(&self, ids: &[String]) -> HashMap<String, Vec<Tag>> {
        let mut tags = HashMap::new();
        let Ok(c) = self.aws.get().await else {
            return tags;
        };
        for batch in ids.chunks(10) {
            let call = c
                .route53
                .list_tags_for_resources()
                .resource_type(TagResourceType::Healthcheck)
                .set_resource_ids(Some(batch.to_vec()));
            let Ok(out) = call.send().await else {
                continue;
            };
            for set in out.resource_tag_sets() {
                let id = set.resource_id().unwrap_or_default().to_owned();
                tags.insert(id, tags_of(set.tags()));
            }
        }
        tags
    }

    async fn health_metric(&self, id: &str) -> Option<f64> {
        let c = self.aws.get().await.ok()?;
        let now = SystemTime::now();
        let metric = Metric::builder()
            .namespace("AWS/Route53")
            .metric_name("HealthCheckStatus")
            .dimensions(Dimension::builder().name("HealthCheckId").value(id).build())
            .build();
        let stat = MetricStat::builder()
            .metric(metric)
            .period(60)
            .stat("Minimum")
            .build();
        let query = MetricDataQuery::builder()
            .id("status")
            .metric_stat(stat)
            .build();
        let out = c
            .cloudwatch
            .get_metric_data()
            .start_time((now - HOUR).into())
            .end_time((now + MINUTE).into())
            .metric_data_queries(query)
            .scan_by(ScanBy::TimestampDescending)
            .send()
            .await
            .ok()?;
        out.metric_data_results()
            .first()
            .and_then(|r| r.values().first().copied())
    }

    async fn change(&self, zone_id: &str, changes: &[Change]) -> R<String> {
        let c = self.aws.get().await?;
        let mut batch = ChangeBatch::builder();
        for change in changes {
            let action = match change.action {
                ChangeAction::Delete => AwsAction::Delete,
                ChangeAction::Upsert => AwsAction::Upsert,
            };
            let one = AwsChange::builder()
                .action(action)
                .resource_record_set(record_set(&change.record)?)
                .build()
                .map_err(build_error)?;
            batch = batch.changes(one);
        }
        let out = c
            .route53
            .change_resource_record_sets()
            .hosted_zone_id(zone_id)
            .change_batch(batch.build().map_err(build_error)?)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .change_info()
            .map(|i| i.status().as_str().to_owned())
            .unwrap_or_default())
    }

    async fn create_health_check(&self, config: &NewHealthCheck) -> R<String> {
        let c = self.aws.get().await?;
        let calculated = config.kind == "CALCULATED";
        let mut b = HealthCheckConfig::builder()
            .r#type(HealthCheckType::from(config.kind.as_str()))
            .inverted(config.inverted);
        if calculated {
            b = b
                .set_child_health_checks(Some(config.children.clone()))
                .set_health_threshold(config.health_threshold);
        } else {
            b = b
                .set_ip_address(config.ip.clone())
                .set_fully_qualified_domain_name(config.domain.clone())
                .set_port(config.port)
                .set_resource_path(config.path.clone())
                .set_request_interval(config.interval)
                .set_failure_threshold(config.failure_threshold);
        }
        let out = c
            .route53
            .create_health_check()
            .caller_reference(caller_reference())
            .health_check_config(b.build().map_err(build_error)?)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .health_check()
            .map(|h| h.id().to_owned())
            .unwrap_or_default())
    }

    async fn name_health_check(&self, id: &str, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.route53
            .change_tags_for_resource()
            .resource_type(TagResourceType::Healthcheck)
            .resource_id(id)
            .add_tags(AwsTag::builder().key("Name").value(name).build())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_health_check(&self, id: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.route53
            .delete_health_check()
            .health_check_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}
