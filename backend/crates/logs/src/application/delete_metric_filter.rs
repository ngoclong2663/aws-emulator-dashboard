use super::LogsUseCases;
use crate::error::LogsError;

impl LogsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_metric_filter(&self, group: &str, name: &str) -> Result<(), LogsError> {
        let names = self.store.metric_filter_names(group, name).await?;
        if !names.iter().any(|n| n == name) {
            return Err(LogsError::FilterNotFound);
        }
        self.store.delete_metric_filter(group, name).await
    }
}
