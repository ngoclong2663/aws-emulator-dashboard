use super::CloudWatchUseCases;
use crate::{domain::StateChange, error::CloudWatchError};

impl CloudWatchUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn set_alarm_state(&self, change: &StateChange) -> Result<(), CloudWatchError> {
        self.alarm_named(&change.name).await?;
        self.store.set_state(change).await
    }
}
