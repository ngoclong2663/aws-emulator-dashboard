//! The ports on the AWS SDK pointed at the emulator.

use async_trait::async_trait;
use aws_sdk_cloudtrail::types::{
    AdvancedEventSelector, DataResource, EventSelector, LookupAttribute, LookupAttributeKey,
    ReadWriteType,
};
use aws_smithy_types::DateTime;
use serde_json::{Map, Value, json};
use shared::aws::{AwsClients, AwsFailure, Clients, aws_failure};

use crate::{
    domain::{
        BasicSelector, EventRecord, Lookup, ObjectRecord, SelectorsRecord, Tag, TrailInput,
        TrailRecord, TrailStatus,
    },
    ports::out::{AccountStore, BucketStore, R, TrailStore},
};

/// Rounded to milliseconds, as the JavaScript SDK reads a time.
pub fn millis(d: &DateTime) -> i64 {
    i64::try_from((d.as_nanos() + 500_000).div_euclid(1_000_000)).unwrap_or(i64::MAX)
}

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

/// A request the SDK refused to build (a required field missing).
pub fn unbuilt(e: impl std::fmt::Display) -> AwsFailure {
    AwsFailure {
        code: None,
        status: None,
        message: e.to_string(),
        network: false,
    }
}

async fn clients(aws: &AwsClients) -> R<Clients> {
    Ok(aws.get().await?)
}

/// [`TrailStore`] on CloudTrail.
pub struct AwsTrailStore {
    aws: AwsClients,
}

impl AwsTrailStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

/// An advanced selector as the JSON the console shows: only the fields it has.
fn advanced_json(a: &AdvancedEventSelector) -> Value {
    let mut out = Map::new();
    if let Some(name) = a.name() {
        out.insert("Name".into(), json!(name));
    }
    let fields: Vec<Value> = a
        .field_selectors()
        .iter()
        .map(|f| {
            let mut m = Map::new();
            m.insert("Field".into(), json!(f.field()));
            for (k, v) in [
                ("Equals", f.equals()),
                ("StartsWith", f.starts_with()),
                ("EndsWith", f.ends_with()),
                ("NotEquals", f.not_equals()),
                ("NotStartsWith", f.not_starts_with()),
                ("NotEndsWith", f.not_ends_with()),
            ] {
                if !v.is_empty() {
                    m.insert(k.into(), json!(v));
                }
            }
            Value::Object(m)
        })
        .collect();
    out.insert("FieldSelectors".into(), Value::Array(fields));
    Value::Object(out)
}

#[async_trait]
impl TrailStore for AwsTrailStore {
    async fn lookup(&self, q: &Lookup) -> R<(Vec<EventRecord>, Option<String>)> {
        let c = clients(&self.aws).await?;
        let mut req = c
            .cloudtrail
            .lookup_events()
            .max_results(q.max)
            .set_next_token(q.token.clone());
        if let Some((key, value)) = &q.attribute {
            let attribute = LookupAttribute::builder()
                .attribute_key(LookupAttributeKey::from(key.as_str()))
                .attribute_value(value)
                .build()
                .map_err(unbuilt)?;
            req = req.lookup_attributes(attribute);
        }
        if let Some(ms) = q.start_ms {
            req = req.start_time(DateTime::from_millis(ms));
        }
        if let Some(ms) = q.end_ms {
            req = req.end_time(DateTime::from_millis(ms));
        }
        let out = req.send().await.map_err(aws_failure)?;
        let events = out
            .events()
            .iter()
            .map(|e| EventRecord {
                event_id: owned(e.event_id()),
                event_name: owned(e.event_name()),
                read_only: owned(e.read_only()),
                access_key_id: owned(e.access_key_id()),
                event_time_ms: e.event_time().map(millis),
                event_source: owned(e.event_source()),
                username: owned(e.username()),
                resources: e
                    .resources()
                    .iter()
                    .map(|r| (owned(r.resource_type()), owned(r.resource_name())))
                    .collect(),
                cloud_trail_event: owned(e.cloud_trail_event()),
            })
            .collect();
        Ok((events, owned(out.next_token())))
    }

    async fn trails(&self, names: Option<&[String]>) -> R<Vec<TrailRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .cloudtrail
            .describe_trails()
            .include_shadow_trails(false)
            .set_trail_name_list(names.map(<[String]>::to_vec))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .trail_list()
            .iter()
            .map(|t| TrailRecord {
                name: owned(t.name()),
                arn: owned(t.trail_arn()),
                bucket: owned(t.s3_bucket_name()),
                prefix: owned(t.s3_key_prefix()),
                home_region: owned(t.home_region()),
                multi_region: t.is_multi_region_trail(),
                validation: t.log_file_validation_enabled(),
                global_events: t.include_global_service_events(),
            })
            .collect())
    }

    async fn status(&self, name: &str) -> R<TrailStatus> {
        let c = clients(&self.aws).await?;
        let s = c
            .cloudtrail
            .get_trail_status()
            .name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(TrailStatus {
            is_logging: s.is_logging(),
            latest_delivery_ms: s.latest_delivery_time().map(millis),
            latest_delivery_error: owned(s.latest_delivery_error()),
            latest_delivery_attempt: owned(s.latest_delivery_attempt_time()),
            start_ms: s.start_logging_time().map(millis),
            stop_ms: s.stop_logging_time().map(millis),
        })
    }

    async fn selectors(&self, arn: &str) -> R<SelectorsRecord> {
        let c = clients(&self.aws).await?;
        let out = c
            .cloudtrail
            .get_event_selectors()
            .trail_name(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(SelectorsRecord {
            basic: out
                .event_selectors()
                .iter()
                .map(|s| BasicSelector {
                    read_write: s.read_write_type().map(|r| r.as_str().to_owned()),
                    management: s.include_management_events(),
                    data: s
                        .data_resources()
                        .iter()
                        .map(|d| (owned(d.r#type()), d.values().to_vec()))
                        .collect(),
                })
                .collect(),
            advanced: out
                .advanced_event_selectors()
                .iter()
                .map(advanced_json)
                .collect(),
        })
    }

    async fn tags(&self, arn: &str) -> R<Vec<Tag>> {
        let c = clients(&self.aws).await?;
        let out = c
            .cloudtrail
            .list_tags()
            .resource_id_list(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .resource_tag_list()
            .first()
            .map(|r| {
                r.tags_list()
                    .iter()
                    .map(|t| Tag {
                        key: t.key().to_owned(),
                        value: t.value().unwrap_or_default().to_owned(),
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    async fn create(&self, input: &TrailInput) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .cloudtrail
            .create_trail()
            .name(&input.name)
            .s3_bucket_name(&input.bucket)
            .set_s3_key_prefix(input.prefix.clone())
            .is_multi_region_trail(input.multi_region)
            .enable_log_file_validation(input.validation)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.trail_arn()))
    }

    async fn update(&self, input: &TrailInput) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .cloudtrail
            .update_trail()
            .name(&input.name)
            .s3_bucket_name(&input.bucket)
            .set_s3_key_prefix(input.prefix.clone())
            .is_multi_region_trail(input.multi_region)
            .enable_log_file_validation(input.validation)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.trail_arn()))
    }

    async fn delete(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.cloudtrail
            .delete_trail()
            .name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_logging(&self, name: &str, on: bool) -> R<()> {
        let c = clients(&self.aws).await?;
        if on {
            c.cloudtrail
                .start_logging()
                .name(name)
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.cloudtrail
                .stop_logging()
                .name(name)
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn put_selectors(
        &self,
        name: &str,
        read_write: &str,
        management: bool,
        data_values: Option<Vec<String>>,
    ) -> R<()> {
        let c = clients(&self.aws).await?;
        let data = data_values.map(|values| {
            vec![
                DataResource::builder()
                    .r#type("AWS::S3::Object")
                    .set_values(Some(values))
                    .build(),
            ]
        });
        let selector = EventSelector::builder()
            .read_write_type(ReadWriteType::from(read_write))
            .include_management_events(management)
            .set_data_resources(data)
            .build();
        c.cloudtrail
            .put_event_selectors()
            .trail_name(name)
            .event_selectors(selector)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// [`BucketStore`] on S3.
pub struct AwsBucketStore {
    aws: AwsClients,
}

impl AwsBucketStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl BucketStore for AwsBucketStore {
    async fn head(&self, bucket: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.s3.head_bucket()
            .bucket(bucket)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn policy(&self, bucket: &str) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_bucket_policy()
                .bucket(bucket)
                .send()
                .await
                .map_err(aws_failure)?;
        Ok(owned(out.policy()))
    }

    async fn put_policy(&self, bucket: &str, policy: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.s3.put_bucket_policy()
            .bucket(bucket)
            .policy(policy)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn objects(&self, bucket: &str) -> R<Vec<ObjectRecord>> {
        let c = clients(&self.aws).await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page =
                c.s3.list_objects_v2()
                    .bucket(bucket)
                    .set_continuation_token(token)
                    .send()
                    .await
                    .map_err(aws_failure)?;
            all.extend(page.contents().iter().map(|o| ObjectRecord {
                key: owned(o.key()),
                size: o.size(),
                modified_ms: o.last_modified().map(millis),
            }));
            token = if page.is_truncated() == Some(true) {
                owned(page.next_continuation_token())
            } else {
                None
            };
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn object(&self, bucket: &str, key: &str) -> R<Vec<u8>> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_object()
                .bucket(bucket)
                .key(key)
                .send()
                .await
                .map_err(aws_failure)?;
        let bytes = out.body.collect().await.map_err(unbuilt)?;
        Ok(bytes.into_bytes().to_vec())
    }
}

/// [`AccountStore`] on STS.
pub struct AwsAccountStore {
    aws: AwsClients,
}

impl AwsAccountStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl AccountStore for AwsAccountStore {
    async fn account(&self) -> R<String> {
        let c = clients(&self.aws).await?;
        let me = c
            .sts
            .get_caller_identity()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(me.account().unwrap_or("000000000000").to_owned())
    }
}
