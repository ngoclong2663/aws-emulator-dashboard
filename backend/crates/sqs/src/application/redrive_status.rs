use super::SqsUseCases;
use crate::{domain::MoveTask, error::SqsError};

impl SqsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn redrive_status(&self, name: &str) -> Result<Option<MoveTask>, SqsError> {
        let url = self.store.url_of(name).await?;
        let arn = self
            .store
            .attributes(&url)
            .await?
            .get("QueueArn")
            .cloned()
            .unwrap_or_default();
        self.store.latest_move_task(&arn).await
    }
}
