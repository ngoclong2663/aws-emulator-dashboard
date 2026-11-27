use super::SqsUseCases;
use crate::{
    domain::{Attributes, NewQueue, rules::validate_queue_name},
    error::SqsError,
};

impl SqsUseCases {
    /// Creates a queue; with a dead-letter queue, sets the redrive policy (both must be the same type).
    #[tracing::instrument(skip(self))]
    pub async fn create_queue(&self, new: NewQueue) -> Result<String, SqsError> {
        validate_queue_name(&new.name, new.fifo).map_err(|m| SqsError::field("name", m, m))?;
        let mut attributes = Attributes::new();
        attributes.insert(
            "VisibilityTimeout".into(),
            new.visibility_timeout.to_string(),
        );
        attributes.insert(
            "MessageRetentionPeriod".into(),
            new.retention_seconds.to_string(),
        );
        attributes.insert("DelaySeconds".into(), new.delay_seconds.to_string());
        if new.fifo {
            attributes.insert("FifoQueue".into(), "true".into());
            attributes.insert(
                "ContentBasedDeduplication".into(),
                new.content_based_deduplication.to_string(),
            );
        }
        if let Some(dlq) = new.dead_letter_queue.as_deref().filter(|d| !d.is_empty()) {
            let dlq_attributes = self
                .store
                .attributes(&self.store.url_of(dlq).await?)
                .await?;
            if (dlq_attributes.get("FifoQueue").map(String::as_str) == Some("true")) != new.fifo {
                return Err(SqsError::field(
                    "deadLetterQueue",
                    "A dead-letter queue must be the same type (standard or FIFO) as its source queue",
                    "Pick a queue of the same type",
                ));
            }
            let policy = serde_json::json!({
                "deadLetterTargetArn": dlq_attributes.get("QueueArn").cloned().unwrap_or_default(),
                "maxReceiveCount": new.max_receive_count,
            });
            attributes.insert("RedrivePolicy".into(), policy.to_string());
        }
        self.store.create(&new.name, attributes).await
    }
}
