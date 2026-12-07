use super::LogsUseCases;
use crate::{
    domain::{LogEvent, rules::EVENTS_MAX},
    error::LogsError,
};

impl LogsUseCases {
    /// A stream's latest events, newest first.
    #[tracing::instrument(skip(self))]
    pub async fn stream_events(
        &self,
        group: &str,
        stream: &str,
    ) -> Result<Vec<LogEvent>, LogsError> {
        let mut events = self.store.stream_events(group, stream, EVENTS_MAX).await?;
        events.sort_by(|a, b| b.t.cmp(&a.t));
        Ok(events)
    }
}
