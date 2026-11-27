use std::collections::BTreeMap;

use async_trait::async_trait;

use crate::{
    domain::{Attributes, Message, MoveTask, OutgoingMessage, ReceiveOptions, Sent},
    error::SqsError,
};

/// What the SQS module needs from a queue service.
#[async_trait]
pub trait QueueStore: Send + Sync + 'static {
    async fn list_urls(&self) -> Result<Vec<String>, SqsError>;
    async fn url_of(&self, name: &str) -> Result<String, SqsError>;
    async fn attributes(&self, url: &str) -> Result<Attributes, SqsError>;
    async fn tags(&self, url: &str) -> Result<BTreeMap<String, String>, SqsError>;
    async fn create(&self, name: &str, attributes: Attributes) -> Result<String, SqsError>;
    async fn delete(&self, url: &str) -> Result<(), SqsError>;
    async fn purge(&self, url: &str) -> Result<(), SqsError>;
    async fn send(&self, url: &str, message: OutgoingMessage) -> Result<Sent, SqsError>;
    async fn receive(&self, url: &str, options: ReceiveOptions) -> Result<Vec<Message>, SqsError>;
    /// DeleteMessageBatch, 10 per call. Returns (deleted, failed).
    async fn delete_messages(
        &self,
        url: &str,
        receipt_handles: &[String],
    ) -> Result<(u64, u64), SqsError>;
    async fn start_move_task(&self, source_arn: &str) -> Result<String, SqsError>;
    async fn latest_move_task(&self, source_arn: &str) -> Result<Option<MoveTask>, SqsError>;
}
