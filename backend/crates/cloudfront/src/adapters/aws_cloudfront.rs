use std::{
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use async_trait::async_trait;
use aws_sdk_cloudfront::types::{
    CacheBehavior, DefaultCacheBehavior, DistributionConfig, FunctionStage, GeoRestriction,
    GeoRestrictionType, InvalidationBatch, Origin, Paths, Restrictions,
};
use aws_sdk_cloudwatch::types::{Dimension, Metric, MetricDataQuery, MetricStat};
use aws_smithy_types::Blob;
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        BucketPolicy, GeoInput, Invalidation, OriginGroup, RawBehavior, RawConfig, RawDistribution,
        RawErrorResponse, RawFunctionResult, RawMetrics, RawOrigin, Tag,
    },
    error::CloudFrontError,
    ports::out::DistributionStore,
};

type R<T> = Result<T, CloudFrontError>;

const HOUR: Duration = Duration::from_secs(3600);
const MINUTE: Duration = Duration::from_secs(60);

/// [`DistributionStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsDistributionStore {
    aws: AwsClients,
}

impl AwsDistributionStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> Option<String> {
    value.map(str::to_owned)
}

fn iso(date: &aws_smithy_types::DateTime) -> Option<String> {
    Some(iso_from_nanos(date.as_nanos()))
}

fn build_error(e: impl std::fmt::Display) -> CloudFrontError {
    CloudFrontError::Internal(e.to_string())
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

fn raw_origin(o: &Origin) -> RawOrigin {
    RawOrigin {
        id: o.id().to_owned(),
        domain: o.domain_name().to_owned(),
        path: owned(o.origin_path()),
        s3: o.s3_origin_config().is_some(),
        oai: o
            .s3_origin_config()
            .map(|s| s.origin_access_identity().to_owned())
            .unwrap_or_default(),
        oac_id: owned(o.origin_access_control_id()),
    }
}

/// The same reading for both kinds of behaviour, which share their fields but not a type.
macro_rules! raw_behavior {
    ($b:expr, $path:expr) => {{
        let b = $b;
        RawBehavior {
            path: $path,
            origin: b.target_origin_id().to_owned(),
            viewer_protocol: b.viewer_protocol_policy().as_str().to_owned(),
            cache_policy_id: owned(b.cache_policy_id()),
            methods: b
                .allowed_methods()
                .map(|m| m.items().iter().map(|x| x.as_str().to_owned()).collect())
                .unwrap_or_default(),
            functions: b
                .function_associations()
                .map(|f| {
                    f.items()
                        .iter()
                        .map(|x| {
                            (
                                x.event_type().as_str().to_owned(),
                                x.function_arn().to_owned(),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default(),
            lambdas: b
                .lambda_function_associations()
                .map(|f| {
                    f.items()
                        .iter()
                        .map(|x| {
                            let arn = x.lambda_function_arn().to_owned();
                            (x.event_type().as_str().to_owned(), arn)
                        })
                        .collect()
                })
                .unwrap_or_default(),
            key_groups_enabled: b.trusted_key_groups().is_some_and(|k| k.enabled()),
            key_groups: b
                .trusted_key_groups()
                .map(|k| k.items().to_vec())
                .unwrap_or_default(),
        }
    }};
}

fn behavior(b: &CacheBehavior) -> RawBehavior {
    raw_behavior!(b, Some(b.path_pattern().to_owned()))
}

fn default_behavior(b: &DefaultCacheBehavior) -> RawBehavior {
    raw_behavior!(b, None)
}

fn raw_config(c: &DistributionConfig) -> RawConfig {
    let geo = c.restrictions().and_then(|r| r.geo_restriction());
    RawConfig {
        enabled: c.enabled(),
        comment: c.comment().to_owned(),
        aliases: c.aliases().map(|a| a.items().to_vec()).unwrap_or_default(),
        origins_quantity: c.origins().map(|o| o.quantity()).unwrap_or(0),
        price_class: c
            .price_class()
            .map(|p| p.as_str().to_owned())
            .unwrap_or_default(),
        default_root: owned(c.default_root_object()),
        origins: c
            .origins()
            .map(|o| o.items().iter().map(raw_origin).collect())
            .unwrap_or_default(),
        behaviors: c
            .cache_behaviors()
            .map(|b| b.items().iter().map(behavior).collect())
            .unwrap_or_default(),
        default_behavior: c.default_cache_behavior().map(default_behavior),
        groups: c
            .origin_groups()
            .map(|g| {
                g.items()
                    .iter()
                    .map(|g| OriginGroup {
                        id: g.id().to_owned(),
                        members: g
                            .members()
                            .map(|m| m.items().iter().map(|x| x.origin_id().to_owned()).collect())
                            .unwrap_or_default(),
                        status_codes: g
                            .failover_criteria()
                            .and_then(|f| f.status_codes())
                            .map(|s| s.items().to_vec())
                            .unwrap_or_default(),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        errors: c
            .custom_error_responses()
            .map(|e| {
                e.items()
                    .iter()
                    .map(|e| RawErrorResponse {
                        code: e.error_code(),
                        page: owned(e.response_page_path()),
                        response_code: owned(e.response_code()),
                        ttl: e.error_caching_min_ttl(),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        geo_type: geo.map(|g| g.restriction_type().as_str().to_owned()),
        geo_countries: geo.map(|g| g.items().to_vec()).unwrap_or_default(),
    }
}

#[async_trait]
impl DistributionStore for AwsDistributionStore {
    async fn list(&self) -> R<Vec<RawDistribution>> {
        let c = self.aws.get().await?;
        let pages = c
            .cloudfront
            .list_distributions()
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        let summaries = pages
            .iter()
            .filter_map(|p| p.distribution_list())
            .flat_map(|l| l.items());
        Ok(summaries
            .map(|d| RawDistribution {
                id: d.id().to_owned(),
                arn: d.arn().to_owned(),
                domain: d.domain_name().to_owned(),
                status: d.status().to_owned(),
                config: RawConfig {
                    enabled: d.enabled(),
                    comment: d.comment().to_owned(),
                    aliases: d.aliases().map(|a| a.items().to_vec()).unwrap_or_default(),
                    origins_quantity: d.origins().map(|o| o.quantity()).unwrap_or(0),
                    price_class: d.price_class().as_str().to_owned(),
                    ..Default::default()
                },
            })
            .collect())
    }

    async fn distribution(&self, id: &str) -> R<Option<RawDistribution>> {
        let c = self.aws.get().await?;
        let out = c
            .cloudfront
            .get_distribution()
            .id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.distribution().map(|d| RawDistribution {
            id: d.id().to_owned(),
            arn: d.arn().to_owned(),
            domain: d.domain_name().to_owned(),
            status: d.status().to_owned(),
            config: d.distribution_config().map(raw_config).unwrap_or_default(),
        }))
    }

    async fn tags(&self, arn: &str) -> Vec<Tag> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let Ok(out) = c
            .cloudfront
            .list_tags_for_resource()
            .resource(arn)
            .send()
            .await
        else {
            return vec![];
        };
        out.tags()
            .map(|t| {
                t.items()
                    .iter()
                    .map(|t| Tag {
                        key: t.key().to_owned(),
                        value: t.value().unwrap_or_default().to_owned(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    async fn invalidations(&self, id: &str) -> Vec<Invalidation> {
        let Ok(c) = self.aws.get().await else {
            return vec![];
        };
        let call = c
            .cloudfront
            .list_invalidations()
            .distribution_id(id)
            .max_items(20);
        let Ok(out) = call.send().await else {
            return vec![];
        };
        out.invalidation_list()
            .map(|l| {
                l.items()
                    .iter()
                    .map(|i| Invalidation {
                        id: i.id().to_owned(),
                        status: i.status().to_owned(),
                        created_at: iso(i.create_time()),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    async fn metrics(&self, id: &str) -> Option<RawMetrics> {
        let c = self.aws.get().await.ok()?;
        let now = SystemTime::now();
        let query = |key: &str, name: &str, stat: &str| {
            let metric = Metric::builder()
                .namespace("AWS/CloudFront")
                .metric_name(name)
                .dimensions(
                    Dimension::builder()
                        .name("DistributionId")
                        .value(id)
                        .build(),
                )
                .dimensions(Dimension::builder().name("Region").value("Global").build())
                .build();
            let stat = MetricStat::builder()
                .metric(metric)
                .period(60)
                .stat(stat)
                .build();
            MetricDataQuery::builder().id(key).metric_stat(stat).build()
        };
        let out = c
            .cloudwatch
            .get_metric_data()
            .start_time((now - HOUR).into())
            .end_time((now + MINUTE).into())
            .metric_data_queries(query("requests", "Requests", "Sum"))
            .metric_data_queries(query("e4", "4xxErrorRate", "Average"))
            .metric_data_queries(query("e5", "5xxErrorRate", "Average"))
            .send()
            .await
            .ok()?;
        let values = |key: &str| {
            out.metric_data_results()
                .iter()
                .find(|r| r.id() == Some(key))
                .map(|r| r.values().to_vec())
                .unwrap_or_default()
        };
        Some(RawMetrics {
            requests: values("requests"),
            errors4xx: values("e4"),
            errors5xx: values("e5"),
        })
    }

    async fn access_control_names(&self) -> HashMap<String, String> {
        let Ok(c) = self.aws.get().await else {
            return HashMap::new();
        };
        let Ok(out) = c.cloudfront.list_origin_access_controls().send().await else {
            return HashMap::new();
        };
        let items = out.origin_access_control_list().map(|l| l.items());
        items
            .unwrap_or_default()
            .iter()
            .map(|o| (o.id().to_owned(), o.name().to_owned()))
            .collect()
    }

    async fn key_group_names(&self) -> HashMap<String, String> {
        let Ok(c) = self.aws.get().await else {
            return HashMap::new();
        };
        let Ok(out) = c.cloudfront.list_key_groups().send().await else {
            return HashMap::new();
        };
        let items = out.key_group_list().map(|l| l.items());
        items
            .unwrap_or_default()
            .iter()
            .map(|k| {
                let group = k.key_group();
                let id = group.map(|g| g.id()).unwrap_or_default().to_owned();
                let name = group
                    .and_then(|g| g.key_group_config())
                    .map(|c| c.name())
                    .unwrap_or_default()
                    .to_owned();
                (id, name)
            })
            .collect()
    }

    async fn bucket_policy(&self, bucket: &str) -> BucketPolicy {
        let Ok(c) = self.aws.get().await else {
            return BucketPolicy::Unreadable;
        };
        match c
            .s3
            .get_bucket_policy()
            .bucket(bucket)
            .send()
            .await
            .map_err(aws_failure)
        {
            Ok(out) => BucketPolicy::Text(owned(out.policy())),
            Err(f) => match f.code.as_deref() {
                Some("NoSuchBucket") => BucketPolicy::Missing,
                Some("NoSuchBucketPolicy") => BucketPolicy::Text(None),
                _ => BucketPolicy::Unreadable,
            },
        }
    }

    async fn create_invalidation(&self, id: &str, paths: &[String]) -> R<Invalidation> {
        let c = self.aws.get().await?;
        let paths = Paths::builder()
            .quantity(i32::try_from(paths.len()).unwrap_or(i32::MAX))
            .set_items(Some(paths.to_vec()))
            .build()
            .map_err(build_error)?;
        let batch = InvalidationBatch::builder()
            .caller_reference(caller_reference())
            .paths(paths)
            .build()
            .map_err(build_error)?;
        let out = c
            .cloudfront
            .create_invalidation()
            .distribution_id(id)
            .invalidation_batch(batch)
            .send()
            .await
            .map_err(aws_failure)?;
        let i = out.invalidation();
        Ok(Invalidation {
            id: i.map(|i| i.id().to_owned()).unwrap_or_default(),
            status: i.map(|i| i.status().to_owned()).unwrap_or_default(),
            created_at: i.and_then(|i| iso(i.create_time())),
        })
    }

    async fn function_etag(&self, name: &str) -> R<Option<String>> {
        let c = self.aws.get().await?;
        let out = c
            .cloudfront
            .describe_function()
            .name(name)
            .stage(FunctionStage::Development)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.e_tag()))
    }

    async fn test_function(
        &self,
        name: &str,
        etag: Option<&str>,
        event: Vec<u8>,
    ) -> R<RawFunctionResult> {
        let c = self.aws.get().await?;
        let out = c
            .cloudfront
            .test_function()
            .name(name)
            .set_if_match(owned(etag))
            .stage(FunctionStage::Development)
            .event_object(Blob::new(event))
            .send()
            .await
            .map_err(aws_failure)?;
        let Some(r) = out.test_result() else {
            return Ok(RawFunctionResult::default());
        };
        Ok(RawFunctionResult {
            output: owned(r.function_output()),
            error: owned(r.function_error_message()),
            utilization: owned(r.compute_utilization()),
            logs: r.function_execution_logs().to_vec(),
        })
    }

    async fn update(&self, id: &str, enabled: Option<bool>, geo: Option<&GeoInput>) -> R<String> {
        let c = self.aws.get().await?;
        let out = c
            .cloudfront
            .get_distribution_config()
            .id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let mut config = out
            .distribution_config()
            .cloned()
            .ok_or(CloudFrontError::DistributionNotFound)?;
        if let Some(enabled) = enabled {
            config.enabled = enabled;
        }
        if let Some(geo) = geo {
            let items = (!geo.countries.is_empty()).then(|| geo.countries.clone());
            let restriction = GeoRestriction::builder()
                .restriction_type(GeoRestrictionType::from(geo.kind.as_str()))
                .quantity(i32::try_from(geo.countries.len()).unwrap_or(i32::MAX))
                .set_items(items)
                .build()
                .map_err(build_error)?;
            config.restrictions =
                Some(Restrictions::builder().geo_restriction(restriction).build());
        }
        let done = c
            .cloudfront
            .update_distribution()
            .id(id)
            .set_if_match(owned(out.e_tag()))
            .distribution_config(config)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(done
            .distribution()
            .map(|d| d.status().to_owned())
            .unwrap_or_default())
    }
}
