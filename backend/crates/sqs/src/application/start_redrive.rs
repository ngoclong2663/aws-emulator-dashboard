use super::SqsUseCases;
use crate::error::SqsError;

impl SqsUseCases {
    /// This queue is a dead-letter queue: move its messages back to their source queues.
    #[tracing::instrument(skip(self))]
    pub async fn start_redrive(&self, name: &str) -> Result<String, SqsError> {
        let url = self.store.url_of(name).await?;
        let arn = self
            .store
            .attributes(&url)
            .await?
            .get("QueueArn")
            .cloned()
            .unwrap_or_default();
        self.store.start_move_task(&arn).await
    }
}
