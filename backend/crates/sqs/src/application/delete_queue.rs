use super::SqsUseCases;
use crate::error::SqsError;

impl SqsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_queue(&self, name: &str) -> Result<(), SqsError> {
        let url = self.store.url_of(name).await?;
        self.store.delete(&url).await
    }
}
