use std::time::{Duration, SystemTime};

use async_trait::async_trait;
use aws_sdk_cloudwatch::types::{Dimension, Metric, MetricDataQuery, MetricStat};
use aws_sdk_sns::types::MessageAttributeValue;
use aws_sdk_sqs::types::QueueAttributeName;
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{
        Attributes, FunctionLookup, KeyMetadata, ListedSubscription, Message, Published,
        QueueLookup, Tag, TopicCounts, rules,
    },
    error::SnsError,
    ports::out::TopicStore,
};

type R<T> = Result<T, SnsError>;

const HOUR: Duration = Duration::from_secs(3600);
const MINUTE: Duration = Duration::from_secs(60);

/// [`TopicStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsTopicStore {
    aws: AwsClients,
}

impl AwsTopicStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

#[async_trait]
impl TopicStore for AwsTopicStore {
    async fn topic_arns(&self) -> R<Vec<String>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.sns.list_topics().set_next_token(token);
            let out = call.send().await.map_err(aws_failure)?;
            all.extend(out.topics().iter().map(|t| owned(t.topic_arn())));
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn topic_attributes(&self, arn: &str) -> R<Attributes> {
        let aws = self.aws.get().await?;
        let out = aws.sns.get_topic_attributes().topic_arn(arn).send().await;
        Ok(out
            .map_err(aws_failure)?
            .attributes()
            .cloned()
            .unwrap_or_default())
    }

    async fn subscriptions(&self, topic_arn: &str) -> R<Vec<ListedSubscription>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.sns.list_subscriptions_by_topic().topic_arn(topic_arn);
            let out = call
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(out.subscriptions().iter().map(|s| ListedSubscription {
                arn: owned(s.subscription_arn()),
                protocol: owned(s.protocol()),
                endpoint: owned(s.endpoint()),
            }));
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn subscription_attributes(&self, arn: &str) -> R<Attributes> {
        let aws = self.aws.get().await?;
        let call = aws.sns.get_subscription_attributes().subscription_arn(arn);
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out.attributes().cloned().unwrap_or_default())
    }

    async fn tags(&self, arn: &str) -> R<Vec<Tag>> {
        let aws = self.aws.get().await?;
        let call = aws.sns.list_tags_for_resource().resource_arn(arn);
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out
            .tags()
            .iter()
            .map(|t| Tag {
                key: t.key().to_owned(),
                value: t.value().to_owned(),
            })
            .collect())
    }

    async fn counts(&self, topic_name: &str) -> TopicCounts {
        let Ok(aws) = self.aws.get().await else {
            return TopicCounts::default();
        };
        let now = SystemTime::now();
        let query = |id: &str, name: &str| {
            let dimension = Dimension::builder().name("TopicName").value(topic_name);
            let metric = Metric::builder()
                .namespace("AWS/SNS")
                .metric_name(name)
                .dimensions(dimension.build())
                .build();
            let stat = MetricStat::builder().metric(metric).period(60).stat("Sum");
            MetricDataQuery::builder()
                .id(id)
                .metric_stat(stat.build())
                .build()
        };
        let call = aws
            .cloudwatch
            .get_metric_data()
            .start_time((now - HOUR).into())
            .end_time((now + MINUTE).into())
            .metric_data_queries(query("published", "NumberOfMessagesPublished"))
            .metric_data_queries(query("delivered", "NumberOfNotificationsDelivered"))
            .metric_data_queries(query("failed", "NumberOfNotificationsFailed"));
        let Ok(out) = call.send().await else {
            return TopicCounts::default();
        };
        let total = |id: &str| {
            let found = out
                .metric_data_results()
                .iter()
                .find(|r| r.id() == Some(id));
            rules::sum(found.map(|r| r.values()).unwrap_or_default())
        };
        TopicCounts {
            published: total("published"),
            delivered: total("delivered"),
            failed: total("failed"),
        }
    }

    async fn queue(&self, name: &str) -> R<QueueLookup> {
        let aws = self.aws.get().await?;
        let found = async {
            let call = aws.sqs.get_queue_url().queue_name(name);
            let url = owned(call.send().await.map_err(aws_failure)?.queue_url());
            let call = aws
                .sqs
                .get_queue_attributes()
                .queue_url(url)
                .attribute_names(QueueAttributeName::Policy)
                .attribute_names(QueueAttributeName::KmsMasterKeyId);
            let out = call.send().await.map_err(aws_failure)?;
            let get = |name: QueueAttributeName| {
                out.attributes()
                    .and_then(|a| a.get(&name))
                    .filter(|v| !v.is_empty())
                    .cloned()
            };
            Ok(QueueLookup::Found {
                policy: get(QueueAttributeName::Policy),
                kms_key_id: get(QueueAttributeName::KmsMasterKeyId),
            })
        };
        match found.await {
            Ok(found) => Ok(found),
            Err(f) => {
                let failure: shared::aws::AwsFailure = f;
                match failure.code.as_deref() {
                    Some("QueueDoesNotExist" | "AWS.SimpleQueueService.NonExistentQueue") => {
                        Ok(QueueLookup::Missing)
                    }
                    Some("AccessDenied" | "AccessDeniedException") => Ok(QueueLookup::Unreadable),
                    _ => Err(failure.into()),
                }
            }
        }
    }

    async fn describe_key(&self, id: &str) -> R<Option<KeyMetadata>> {
        let aws = self.aws.get().await?;
        match aws.kms.describe_key().key_id(id).send().await {
            Ok(out) => Ok(out.key_metadata().map(|m| KeyMetadata {
                key_id: m.key_id().to_owned(),
                arn: m.arn().map(str::to_owned),
                state: m.key_state().map(|s| s.as_str().to_owned()),
                manager: m.key_manager().map(|s| s.as_str().to_owned()),
            })),
            Err(e) => {
                let f = aws_failure(e);
                if f.code.as_deref() == Some("NotFoundException") {
                    Ok(None)
                } else {
                    Err(f.into())
                }
            }
        }
    }

    async fn key_policy(&self, key_id: &str) -> R<Option<String>> {
        let aws = self.aws.get().await?;
        let call = aws
            .kms
            .get_key_policy()
            .key_id(key_id)
            .policy_name("default");
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out.policy().map(str::to_owned))
    }

    async fn function_policy(&self, name: &str) -> R<FunctionLookup> {
        let aws = self.aws.get().await?;
        let call = aws.lambda.get_function_configuration().function_name(name);
        if let Err(e) = call.send().await {
            let f = aws_failure(e);
            return match f.code.as_deref() {
                Some("ResourceNotFoundException") => Ok(FunctionLookup::Missing),
                _ => Err(f.into()),
            };
        }
        match aws.lambda.get_policy().function_name(name).send().await {
            Ok(out) => Ok(FunctionLookup::Found(
                out.policy().filter(|p| !p.is_empty()).map(str::to_owned),
            )),
            Err(e) => {
                let f = aws_failure(e);
                match f.code.as_deref() {
                    // No policy: nothing may call the function.
                    Some("ResourceNotFoundException") => Ok(FunctionLookup::Found(None)),
                    _ => Err(f.into()),
                }
            }
        }
    }

    async fn publish(&self, m: &Message) -> R<Published> {
        let aws = self.aws.get().await?;
        let mut call = aws
            .sns
            .publish()
            .topic_arn(&m.topic_arn)
            .message(&m.message)
            .set_subject(m.subject.clone())
            .set_message_group_id(m.group_id.clone())
            .set_message_deduplication_id(m.deduplication_id.clone());
        for a in &m.attributes {
            let value = MessageAttributeValue::builder()
                .data_type(a.kind.as_str())
                .string_value(&a.value)
                .build()
                .map_err(|e| SnsError::Invalid(e.to_string()))?;
            call = call.message_attributes(&a.name, value);
        }
        let out = call.send().await.map_err(aws_failure)?;
        Ok(Published {
            message_id: owned(out.message_id()),
            sequence_number: out.sequence_number().map(str::to_owned),
        })
    }

    async fn set_subscription_attribute(&self, arn: &str, name: &str, value: &str) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws
            .sns
            .set_subscription_attributes()
            .subscription_arn(arn)
            .attribute_name(name)
            .attribute_value(value);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }

    async fn unsubscribe(&self, arn: &str) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws.sns.unsubscribe().subscription_arn(arn);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }
}
