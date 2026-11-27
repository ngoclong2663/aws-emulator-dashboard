use super::SqsUseCases;
use crate::{domain::Queue, error::SqsError};

impl SqsUseCases {
    /// Every queue, sorted by name. The caller also gets all queues to find dead-letter sources.
    #[tracing::instrument(skip(self))]
    pub async fn list_queues(&self) -> Result<Vec<Queue>, SqsError> {
        let mut queues = self.all_queues().await?;
        queues.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(queues)
    }
}
