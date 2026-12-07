use super::CloudWatchUseCases;
use crate::error::CloudWatchError;

impl CloudWatchUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_alarm(&self, name: &str) -> Result<(), CloudWatchError> {
        self.alarm_named(name).await?;
        self.store.delete_alarm(name).await
    }
}
