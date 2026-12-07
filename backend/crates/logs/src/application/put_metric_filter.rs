use super::LogsUseCases;
use crate::{domain::MetricFilterInput, error::LogsError};

impl LogsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn put_metric_filter(&self, input: &MetricFilterInput) -> Result<(), LogsError> {
        self.group_named(&input.group).await?;
        self.store.put_metric_filter(input).await
    }
}
