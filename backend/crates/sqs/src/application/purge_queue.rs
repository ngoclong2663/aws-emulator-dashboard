use super::SqsUseCases;
use crate::error::SqsError;

impl SqsUseCases {
    /// One purge per queue every 60 seconds (PURGE_IN_PROGRESS otherwise).
    #[tracing::instrument(skip(self))]
    pub async fn purge_queue(&self, name: &str) -> Result<(), SqsError> {
        let url = self.store.url_of(name).await?;
        self.store.purge(&url).await
    }
}
