use std::collections::BTreeMap;

use async_trait::async_trait;
use aws_sdk_sqs::types::{
    DeleteMessageBatchRequestEntry, MessageAttributeValue, MessageSystemAttributeName,
    QueueAttributeName,
};
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{
        Attributes, Message, MessageAttribute, MoveTask, OutgoingMessage, ReceiveOptions, Sent,
    },
    error::SqsError,
    ports::out::QueueStore,
};

/// [`QueueStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsQueueStore {
    aws: AwsClients,
}

impl AwsQueueStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn sqs(&self) -> Result<aws_sdk_sqs::Client, SqsError> {
        Ok(self.aws.get().await?.sqs)
    }
}

fn invalid(e: impl std::fmt::Display) -> SqsError {
    SqsError::Invalid(e.to_string())
}

#[async_trait]
impl QueueStore for AwsQueueStore {
    async fn list_urls(&self) -> Result<Vec<String>, SqsError> {
        let sqs = self.sqs().await?;
        let mut urls = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = sqs
                .list_queues()
                .set_next_token(token.clone())
                .max_results(1000)
                .send()
                .await
                .map_err(aws_failure)?;
            urls.extend(page.queue_urls().iter().cloned());
            token = page.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(urls);
            }
        }
    }

    async fn url_of(&self, name: &str) -> Result<String, SqsError> {
        let out = self
            .sqs()
            .await?
            .get_queue_url()
            .queue_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.queue_url().unwrap_or_default().to_owned())
    }

    async fn attributes(&self, url: &str) -> Result<Attributes, SqsError> {
        let out = self
            .sqs()
            .await?
            .get_queue_attributes()
            .queue_url(url)
            .attribute_names(QueueAttributeName::All)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .attributes()
            .map(|a| {
                a.iter()
                    .map(|(k, v)| (k.as_str().to_owned(), v.clone()))
                    .collect()
            })
            .unwrap_or_default())
    }

    async fn tags(&self, url: &str) -> Result<BTreeMap<String, String>, SqsError> {
        let out = self
            .sqs()
            .await?
            .list_queue_tags()
            .queue_url(url)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .tags()
            .map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default())
    }

    async fn create(&self, name: &str, attributes: Attributes) -> Result<String, SqsError> {
        let mut request = self.sqs().await?.create_queue().queue_name(name);
        for (key, value) in attributes {
            request = request.attributes(QueueAttributeName::from(key.as_str()), value);
        }
        let out = request.send().await.map_err(aws_failure)?;
        Ok(out.queue_url().unwrap_or_default().to_owned())
    }

    async fn delete(&self, url: &str) -> Result<(), SqsError> {
        self.sqs()
            .await?
            .delete_queue()
            .queue_url(url)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn purge(&self, url: &str) -> Result<(), SqsError> {
        self.sqs()
            .await?
            .purge_queue()
            .queue_url(url)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn send(&self, url: &str, message: OutgoingMessage) -> Result<Sent, SqsError> {
        let mut request = self
            .sqs()
            .await?
            .send_message()
            .queue_url(url)
            .message_body(message.body)
            .set_delay_seconds(message.delay_seconds)
            .set_message_group_id(message.group_id)
            .set_message_deduplication_id(message.deduplication_id);
        for attribute in message.attributes {
            let value = MessageAttributeValue::builder()
                .data_type(attribute.kind)
                .string_value(attribute.value)
                .build()
                .map_err(invalid)?;
            request = request.message_attributes(attribute.name, value);
        }
        let out = request.send().await.map_err(aws_failure)?;
        Ok(Sent {
            message_id: out.message_id().unwrap_or_default().to_owned(),
            sequence_number: out.sequence_number().map(str::to_owned),
        })
    }

    async fn receive(&self, url: &str, options: ReceiveOptions) -> Result<Vec<Message>, SqsError> {
        let out = self
            .sqs()
            .await?
            .receive_message()
            .queue_url(url)
            .max_number_of_messages(options.max)
            .set_visibility_timeout(options.visibility_timeout)
            .wait_time_seconds(options.wait_seconds)
            .message_attribute_names("All")
            .message_system_attribute_names(MessageSystemAttributeName::All)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .messages()
            .iter()
            .map(|m| {
                let system = |key: MessageSystemAttributeName| {
                    m.attributes().and_then(|a| a.get(&key)).cloned()
                };
                let mut attributes: Vec<MessageAttribute> = m
                    .message_attributes()
                    .map(|a| {
                        a.iter()
                            .map(|(name, v)| MessageAttribute {
                                name: name.clone(),
                                kind: v.data_type().to_owned(),
                                value: v.string_value().unwrap_or_default().to_owned(),
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                attributes.sort_by(|a, b| a.name.cmp(&b.name));
                Message {
                    message_id: m.message_id().unwrap_or_default().to_owned(),
                    receipt_handle: m.receipt_handle().unwrap_or_default().to_owned(),
                    body: m.body().unwrap_or_default().to_owned(),
                    attributes,
                    receive_count: system(MessageSystemAttributeName::ApproximateReceiveCount)
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0),
                    sent_at_millis: system(MessageSystemAttributeName::SentTimestamp)
                        .and_then(|v| v.parse().ok()),
                    first_received_at_millis: system(
                        MessageSystemAttributeName::ApproximateFirstReceiveTimestamp,
                    )
                    .and_then(|v| v.parse().ok()),
                    group_id: system(MessageSystemAttributeName::MessageGroupId),
                    deduplication_id: system(MessageSystemAttributeName::MessageDeduplicationId),
                }
            })
            .collect())
    }

    async fn delete_messages(
        &self,
        url: &str,
        receipt_handles: &[String],
    ) -> Result<(u64, u64), SqsError> {
        let sqs = self.sqs().await?;
        let (mut deleted, mut failed) = (0u64, 0u64);
        for batch in receipt_handles.chunks(10) {
            let entries = batch
                .iter()
                .enumerate()
                .map(|(i, handle)| {
                    DeleteMessageBatchRequestEntry::builder()
                        .id(i.to_string())
                        .receipt_handle(handle)
                        .build()
                        .map_err(invalid)
                })
                .collect::<Result<Vec<_>, _>>()?;
            let out = sqs
                .delete_message_batch()
                .queue_url(url)
                .set_entries(Some(entries))
                .send()
                .await
                .map_err(aws_failure)?;
            deleted += out.successful().len() as u64;
            failed += out.failed().len() as u64;
        }
        Ok((deleted, failed))
    }

    async fn start_move_task(&self, source_arn: &str) -> Result<String, SqsError> {
        let out = self
            .sqs()
            .await?
            .start_message_move_task()
            .source_arn(source_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.task_handle().unwrap_or_default().to_owned())
    }

    async fn latest_move_task(&self, source_arn: &str) -> Result<Option<MoveTask>, SqsError> {
        let out = self
            .sqs()
            .await?
            .list_message_move_tasks()
            .source_arn(source_arn)
            .max_results(1)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.results().first().map(|t| MoveTask {
            status: t.status().unwrap_or("UNKNOWN").to_owned(),
            moved: t.approximate_number_of_messages_moved(),
            to_move: t.approximate_number_of_messages_to_move(),
            started_at_millis: Some(t.started_timestamp()).filter(|ms| *ms > 0),
            failure_reason: t.failure_reason().map(str::to_owned),
        }))
    }
}
