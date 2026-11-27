use super::SqsUseCases;
use crate::error::SqsError;

impl SqsUseCases {
    #[tracing::instrument(skip(self, receipt_handles))]
    pub async fn delete_messages(
        &self,
        name: &str,
        receipt_handles: &[String],
    ) -> Result<(u64, u64), SqsError> {
        if receipt_handles.is_empty() {
            return Err(SqsError::Invalid("Select at least one message".into()));
        }
        let url = self.store.url_of(name).await?;
        self.store.delete_messages(&url, receipt_handles).await
    }
}
