use super::LogsUseCases;
use crate::{
    domain::{LogGroupDetails, rules::STREAMS_MAX},
    error::LogsError,
};

impl LogsUseCases {
    /// With its metric filters and subscription filters (by name), and the streams with the
    /// latest events (latest first).
    #[tracing::instrument(skip(self))]
    pub async fn get_group(&self, name: &str) -> Result<LogGroupDetails, LogsError> {
        let mut group = self.group_named(name).await?;
        let (mut filters, mut subs, mut streams) = tokio::try_join!(
            self.store.metric_filters(name),
            self.store.subscription_filters(name),
            self.store.streams(name, STREAMS_MAX),
        )?;
        filters.sort_by(|a, b| a.name.cmp(&b.name));
        subs.sort_by(|a, b| a.name.cmp(&b.name));
        streams.sort_by(|a, b| {
            let last = |s: &crate::domain::LogStream| s.last_event_at.clone().unwrap_or_default();
            last(b).cmp(&last(a)).then_with(|| a.name.cmp(&b.name))
        });
        group.metric_filters = filters.len() as i64;
        Ok(LogGroupDetails {
            group,
            metric_filter_list: filters,
            subscription_filters: subs,
            streams,
        })
    }
}
