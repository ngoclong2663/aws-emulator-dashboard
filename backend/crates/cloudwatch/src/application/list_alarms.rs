use super::CloudWatchUseCases;
use crate::{domain::Alarm, error::CloudWatchError};

impl CloudWatchUseCases {
    /// Metric and composite alarms by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_alarms(&self) -> Result<Vec<Alarm>, CloudWatchError> {
        self.all_alarms(None).await
    }

    pub(super) async fn all_alarms(
        &self,
        names: Option<&[String]>,
    ) -> Result<Vec<Alarm>, CloudWatchError> {
        let mut alarms: Vec<Alarm> = self
            .store
            .alarms(names)
            .await?
            .into_iter()
            .map(|f| f.alarm)
            .collect();
        alarms.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(alarms)
    }
}
