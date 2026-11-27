use super::SqsUseCases;
use crate::{
    domain::{MAX_MESSAGE_BYTES, OutgoingMessage, Sent},
    error::SqsError,
};

impl SqsUseCases {
    /// FIFO queues need a group ID and take no per-message delay.
    #[tracing::instrument(skip(self, message))]
    pub async fn send_message(
        &self,
        name: &str,
        mut message: OutgoingMessage,
    ) -> Result<Sent, SqsError> {
        if message.body.len() > MAX_MESSAGE_BYTES {
            return Err(SqsError::field(
                "body",
                "A message can be at most 1 MiB",
                "A message can be at most 1 MiB",
            ));
        }
        if name.ends_with(".fifo") {
            if message.group_id.as_deref().is_none_or(str::is_empty) {
                return Err(SqsError::field(
                    "groupId",
                    "FIFO queues need a message group ID",
                    "Enter a message group ID",
                ));
            }
            message.delay_seconds = None;
            message.deduplication_id = message.deduplication_id.filter(|d| !d.is_empty());
        } else {
            message.group_id = None;
            message.deduplication_id = None;
        }
        let url = self.store.url_of(name).await?;
        self.store.send(&url, message).await
    }
}
