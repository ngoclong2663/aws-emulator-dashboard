use super::CloudWatchUseCases;
use crate::{
    domain::{AlarmInput, AlarmKind, KeptSettings},
    error::CloudWatchError,
};

impl CloudWatchUseCases {
    /// Creates or replaces a metric alarm; whether its actions are enabled, and its actions on
    /// INSUFFICIENT_DATA, set elsewhere, are kept.
    #[tracing::instrument(skip(self))]
    pub async fn put_alarm(&self, input: &AlarmInput) -> Result<(), CloudWatchError> {
        let existing = self
            .store
            .alarms(Some(std::slice::from_ref(&input.name)))
            .await?;
        if existing
            .iter()
            .any(|a| a.alarm.kind == AlarmKind::Composite)
        {
            return Err(CloudWatchError::AlarmExists);
        }
        let kept = existing
            .into_iter()
            .find(|a| a.alarm.kind == AlarmKind::Metric);
        let kept = KeptSettings {
            actions_enabled: kept.as_ref().is_none_or(|a| a.alarm.actions_enabled),
            insufficient_actions: kept
                .map(|a| a.alarm.insufficient_actions)
                .unwrap_or_default(),
        };
        self.store.put_alarm(input, &kept).await
    }
}
