//! The ports on the AWS SDK pointed at the emulator.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use aws_sdk_config::types::{
    ComplianceType, ConfigRule, ConfigurationRecorder, DeliveryChannel, Owner, RecordingGroup,
    ResourceType, Scope, Source,
};
use aws_smithy_runtime_api::{
    box_error::BoxError,
    client::{
        interceptors::{Intercept, context::AfterDeserializationInterceptorContextRef},
        runtime_components::RuntimeComponents,
    },
};
use aws_smithy_types::config_bag::ConfigBag;
use cloudtrail::adapters::{millis, unbuilt};
use serde_json::Value;
use shared::aws::{AwsClients, Clients, aws_failure};
use stepfunctions::domain::json::parse;

use crate::{
    domain::{
        ChannelRecord, EvaluationRecord, EvaluationStatus, ItemRecord, PasswordPolicy,
        RecorderRecord, RecorderStatusRecord, RuleInput, RuleRecord, Tag,
    },
    ports::out::{ConfigStore, Page, R, SettingsReader},
};

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

fn token(t: Option<&str>) -> Option<String> {
    t.filter(|t| !t.is_empty()).map(str::to_owned)
}

async fn clients(aws: &AwsClients) -> R<Clients> {
    Ok(aws.get().await?)
}

/// Keeps the body of a response: the SDK reads Config's maps into hash maps, which lose the order
/// the console shows them in.
#[derive(Debug, Clone, Default)]
struct RawBody(Arc<Mutex<Option<Vec<u8>>>>);

impl RawBody {
    fn take(&self) -> Option<Vec<u8>> {
        self.0.lock().ok().and_then(|mut b| b.take())
    }
}

impl Intercept for RawBody {
    fn name(&self) -> &'static str {
        "RawBody"
    }

    fn read_after_deserialization(
        &self,
        context: &AfterDeserializationInterceptorContextRef<'_>,
        _runtime_components: &RuntimeComponents,
        _cfg: &mut ConfigBag,
    ) -> Result<(), BoxError> {
        if let Some(bytes) = context.response().body().bytes()
            && let Ok(mut slot) = self.0.lock()
        {
            *slot = Some(bytes.to_vec());
        }
        Ok(())
    }
}

/// A map of strings in a JSON object, in its order.
fn pairs(v: Option<&Value>) -> Vec<(String, String)> {
    v.and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .map(|(k, v)| {
                    let v = match v {
                        Value::String(s) => s.clone(),
                        other => other.to_string(),
                    };
                    (k.clone(), v)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// A configuration item from Config's JSON. Times are epoch seconds, rounded to milliseconds as
/// the JavaScript SDK does.
fn item_from_json(v: &Value) -> ItemRecord {
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_owned);
    ItemRecord {
        time_ms: v
            .get("configurationItemCaptureTime")
            .and_then(Value::as_f64)
            .map(|secs| (secs * 1000.0).round() as i64),
        status: s("configurationItemStatus"),
        configuration: s("configuration"),
        supplementary: pairs(v.get("supplementaryConfiguration")),
        tags: pairs(v.get("tags")),
        resource_name: s("resourceName"),
        arn: s("arn"),
    }
}

fn sorted(map: Option<&std::collections::HashMap<String, String>>) -> Vec<(String, String)> {
    let mut all: Vec<(String, String)> = map
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default();
    all.sort();
    all
}

fn evaluation(e: &aws_sdk_config::types::EvaluationResult) -> EvaluationRecord {
    let q = e
        .evaluation_result_identifier()
        .and_then(|i| i.evaluation_result_qualifier());
    EvaluationRecord {
        rule: owned(q.and_then(|q| q.config_rule_name())),
        resource_type: owned(q.and_then(|q| q.resource_type())),
        resource_id: owned(q.and_then(|q| q.resource_id())),
        compliance: e.compliance_type().map(|c| c.as_str().to_owned()),
        time_ms: e.result_recorded_time().map(millis),
        annotation: owned(e.annotation()),
    }
}

/// [`ConfigStore`] on AWS Config.
pub struct AwsConfigStore {
    aws: AwsClients,
}

impl AwsConfigStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl ConfigStore for AwsConfigStore {
    async fn recorders(&self) -> R<Vec<RecorderRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_configuration_recorders()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .configuration_recorders()
            .iter()
            .map(|r| RecorderRecord {
                name: owned(r.name()),
                role_arn: owned(r.role_arn()),
                all_supported: r.recording_group().is_some_and(|g| g.all_supported()),
                types: r
                    .recording_group()
                    .map(|g| {
                        g.resource_types()
                            .iter()
                            .map(|t| t.as_str().to_owned())
                            .collect()
                    })
                    .unwrap_or_default(),
            })
            .collect())
    }

    async fn recorder_statuses(&self) -> R<Vec<RecorderStatusRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_configuration_recorder_status()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .configuration_recorders_status()
            .iter()
            .map(|s| RecorderStatusRecord {
                name: owned(s.name()),
                recording: s.recording(),
                last_status: s.last_status().map(|x| x.as_str().to_owned()),
                last_error: owned(s.last_error_message()),
                last_start_ms: s.last_start_time().map(millis),
                last_stop_ms: s.last_stop_time().map(millis),
            })
            .collect())
    }

    async fn channels(&self) -> R<Vec<ChannelRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_delivery_channels()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .delivery_channels()
            .iter()
            .map(|d| ChannelRecord {
                name: owned(d.name()),
                bucket: owned(d.s3_bucket_name()),
                prefix: owned(d.s3_key_prefix()),
                topic_arn: owned(d.sns_topic_arn()),
            })
            .collect())
    }

    async fn discovered_types(&self) -> R<Vec<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .get_discovered_resource_counts()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .resource_counts()
            .iter()
            .filter_map(|r| r.resource_type().map(|t| t.as_str().to_owned()))
            .filter(|t| !t.is_empty())
            .collect())
    }

    async fn discovered(
        &self,
        kind: &str,
        next: Option<String>,
    ) -> R<Page<(String, Option<String>)>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .list_discovered_resources()
            .resource_type(ResourceType::from(kind))
            .set_next_token(next)
            .send()
            .await
            .map_err(aws_failure)?;
        let ids = out
            .resource_identifiers()
            .iter()
            .map(|r| {
                (
                    r.resource_id().unwrap_or_default().to_owned(),
                    owned(r.resource_name()),
                )
            })
            .collect();
        Ok((ids, token(out.next_token())))
    }

    async fn rules(&self, names: Option<&[String]>, next: Option<String>) -> R<Page<RuleRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_config_rules()
            .set_config_rule_names(names.map(<[String]>::to_vec))
            .set_next_token(next)
            .send()
            .await
            .map_err(aws_failure)?;
        let rules = out
            .config_rules()
            .iter()
            .map(|r| RuleRecord {
                name: owned(r.config_rule_name()),
                arn: owned(r.config_rule_arn()),
                description: owned(r.description()),
                owner: r
                    .source()
                    .map(|s| s.owner().as_str().to_owned())
                    .unwrap_or_default(),
                identifier: owned(r.source().and_then(|s| s.source_identifier())),
                message_type: r
                    .source()
                    .and_then(|s| s.source_details().first())
                    .and_then(|d| d.message_type())
                    .map(|m| m.as_str().to_owned()),
                max_frequency: r
                    .maximum_execution_frequency()
                    .map(|f| f.as_str().to_owned()),
                scope_types: r
                    .scope()
                    .map(|s| s.compliance_resource_types().to_vec())
                    .unwrap_or_default(),
                input_parameters: owned(r.input_parameters()),
            })
            .collect();
        Ok((rules, token(out.next_token())))
    }

    async fn compliance_by_rule(&self, names: &[String]) -> R<Vec<(String, Option<String>)>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_compliance_by_config_rule()
            .set_config_rule_names(Some(names.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .compliance_by_config_rules()
            .iter()
            .map(|r| {
                (
                    r.config_rule_name().unwrap_or_default().to_owned(),
                    r.compliance()
                        .and_then(|c| c.compliance_type())
                        .map(|t| t.as_str().to_owned()),
                )
            })
            .collect())
    }

    async fn evaluation_status(&self, names: &[String]) -> R<Vec<EvaluationStatus>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_config_rule_evaluation_status()
            .set_config_rule_names(Some(names.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .config_rules_evaluation_status()
            .iter()
            .map(|s| EvaluationStatus {
                name: owned(s.config_rule_name()),
                last_success_ms: s.last_successful_evaluation_time().map(millis),
                last_error: owned(s.last_error_message()),
            })
            .collect())
    }

    async fn rule_results(
        &self,
        name: &str,
        types: Option<&[String]>,
        next: Option<String>,
    ) -> R<Page<EvaluationRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .get_compliance_details_by_config_rule()
            .config_rule_name(name)
            .set_compliance_types(
                types.map(|t| t.iter().map(|x| ComplianceType::from(x.as_str())).collect()),
            )
            .limit(100)
            .set_next_token(next)
            .send()
            .await
            .map_err(aws_failure)?;
        let results = out.evaluation_results().iter().map(evaluation).collect();
        Ok((results, token(out.next_token())))
    }

    async fn rule_tags(&self, arn: &str) -> R<Vec<Tag>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .list_tags_for_resource()
            .resource_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .tags()
            .iter()
            .map(|t| Tag {
                key: t.key().unwrap_or_default().to_owned(),
                value: t.value().unwrap_or_default().to_owned(),
            })
            .collect())
    }

    async fn compliance_by_resource(
        &self,
        kind: &str,
        next: Option<String>,
    ) -> R<Page<(String, String)>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .describe_compliance_by_resource()
            .resource_type(kind)
            .set_next_token(next)
            .send()
            .await
            .map_err(aws_failure)?;
        let found = out
            .compliance_by_resources()
            .iter()
            .filter_map(|r| {
                let id = r.resource_id().filter(|i| !i.is_empty())?;
                let kind = r.compliance()?.compliance_type()?.as_str();
                (!kind.is_empty()).then(|| (id.to_owned(), kind.to_owned()))
            })
            .collect();
        Ok((found, token(out.next_token())))
    }

    async fn history(&self, kind: &str, id: &str, next: Option<String>) -> R<Page<ItemRecord>> {
        let c = clients(&self.aws).await?;
        let raw = RawBody::default();
        let out = c
            .config
            .get_resource_config_history()
            .resource_type(ResourceType::from(kind))
            .resource_id(id)
            .set_next_token(next)
            .limit(100)
            .customize()
            .interceptor(raw.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        let doc = raw
            .take()
            .and_then(|b| parse(&String::from_utf8_lossy(&b)).ok());
        if let Some(Value::Object(doc)) = doc {
            let items = doc
                .get("configurationItems")
                .and_then(Value::as_array)
                .map(|all| all.iter().map(item_from_json).collect())
                .unwrap_or_default();
            let next = doc.get("nextToken").and_then(Value::as_str);
            return Ok((items, token(next)));
        }
        // Without the body: from the SDK, with the maps sorted.
        let items = out
            .configuration_items()
            .iter()
            .map(|i| ItemRecord {
                time_ms: i.configuration_item_capture_time().map(millis),
                status: i.configuration_item_status().map(|s| s.as_str().to_owned()),
                configuration: owned(i.configuration()),
                supplementary: sorted(i.supplementary_configuration()),
                tags: sorted(i.tags()),
                resource_name: owned(i.resource_name()),
                arn: owned(i.arn()),
            })
            .collect();
        Ok((items, token(out.next_token())))
    }

    async fn resource_results(&self, kind: &str, id: &str) -> R<Vec<EvaluationRecord>> {
        let c = clients(&self.aws).await?;
        let out = c
            .config
            .get_compliance_details_by_resource()
            .resource_type(kind)
            .resource_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.evaluation_results().iter().map(evaluation).collect())
    }

    async fn put_recorder(&self, name: &str, role_arn: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        let recorder = ConfigurationRecorder::builder()
            .name(name)
            .role_arn(role_arn)
            .recording_group(
                RecordingGroup::builder()
                    .all_supported(true)
                    .include_global_resource_types(false)
                    .build(),
            )
            .build();
        c.config
            .put_configuration_recorder()
            .configuration_recorder(recorder)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_channel(&self, name: &str, bucket: &str, prefix: Option<&str>) -> R<()> {
        let c = clients(&self.aws).await?;
        let channel = DeliveryChannel::builder()
            .name(name)
            .s3_bucket_name(bucket)
            .set_s3_key_prefix(owned(prefix))
            .build();
        c.config
            .put_delivery_channel()
            .delivery_channel(channel)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_recording(&self, name: &str, on: bool) -> R<()> {
        let c = clients(&self.aws).await?;
        if on {
            c.config
                .start_configuration_recorder()
                .configuration_recorder_name(name)
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.config
                .stop_configuration_recorder()
                .configuration_recorder_name(name)
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn put_rule(&self, input: &RuleInput) -> R<()> {
        let c = clients(&self.aws).await?;
        let source = Source::builder()
            .owner(Owner::Aws)
            .source_identifier(&input.identifier)
            .build()
            .map_err(unbuilt)?;
        let scope = (!input.scope_types.is_empty()).then(|| {
            Scope::builder()
                .set_compliance_resource_types(Some(input.scope_types.clone()))
                .build()
        });
        let rule = ConfigRule::builder()
            .config_rule_name(&input.name)
            .set_description(input.description.clone())
            .source(source)
            .set_scope(scope)
            .set_input_parameters(input.input_parameters.clone())
            .build();
        c.config
            .put_config_rule()
            .config_rule(rule)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_rule(&self, name: &str) -> R<()> {
        let c = clients(&self.aws).await?;
        c.config
            .delete_config_rule()
            .config_rule_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn evaluate(&self, names: &[String]) -> R<()> {
        let c = clients(&self.aws).await?;
        c.config
            .start_config_rules_evaluation()
            .set_config_rule_names(Some(names.to_vec()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// [`SettingsReader`] on S3, SQS and IAM.
pub struct AwsSettingsReader {
    aws: AwsClients,
}

impl AwsSettingsReader {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl SettingsReader for AwsSettingsReader {
    async fn versioning(&self, bucket: &str) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_bucket_versioning()
                .bucket(bucket)
                .send()
                .await
                .map_err(aws_failure)?;
        Ok(out.status().map(|s| s.as_str().to_owned()))
    }

    async fn encryption(&self, bucket: &str) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_bucket_encryption()
                .bucket(bucket)
                .send()
                .await
                .map_err(aws_failure)?;
        Ok(out
            .server_side_encryption_configuration()
            .and_then(|c| c.rules().first())
            .and_then(|r| r.apply_server_side_encryption_by_default())
            .map(|d| d.sse_algorithm().as_str().to_owned())
            .filter(|a| !a.is_empty()))
    }

    async fn bucket_tags(&self, bucket: &str) -> R<Vec<(String, String)>> {
        let c = clients(&self.aws).await?;
        let out =
            c.s3.get_bucket_tagging()
                .bucket(bucket)
                .send()
                .await
                .map_err(aws_failure)?;
        Ok(out
            .tag_set()
            .iter()
            .map(|t| (t.key().to_owned(), t.value().to_owned()))
            .collect())
    }

    async fn queue_tags(&self, id: &str) -> R<Vec<(String, String)>> {
        let c = clients(&self.aws).await?;
        let url = if id.starts_with("http") {
            Some(id.to_owned())
        } else {
            let out = c
                .sqs
                .get_queue_url()
                .queue_name(id)
                .send()
                .await
                .map_err(aws_failure)?;
            owned(out.queue_url())
        };
        let out = c
            .sqs
            .list_queue_tags()
            .set_queue_url(url)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(sorted(out.tags()))
    }

    async fn password_policy(&self) -> R<Option<PasswordPolicy>> {
        let c = clients(&self.aws).await?;
        let out = c
            .iam
            .get_account_password_policy()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.password_policy().map(|p| PasswordPolicy {
            uppercase: p.require_uppercase_characters(),
            lowercase: p.require_lowercase_characters(),
            symbols: p.require_symbols(),
            numbers: p.require_numbers(),
            min_length: p.minimum_password_length().map(i64::from),
            reuse_prevention: p.password_reuse_prevention().map(i64::from),
            max_age: p.max_password_age().map(i64::from),
        }))
    }

    async fn role_trust(&self, name: &str) -> R<Option<String>> {
        let c = clients(&self.aws).await?;
        let out = c
            .iam
            .get_role()
            .role_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .role()
            .and_then(|r| r.assume_role_policy_document())
            .map(str::to_owned))
    }
}
