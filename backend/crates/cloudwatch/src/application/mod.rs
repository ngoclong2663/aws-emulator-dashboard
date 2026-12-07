//! CloudWatch use cases, all methods on [`CloudWatchUseCases`].

use std::sync::Arc;

use crate::{
    domain::{FoundAlarm, MetricQuery, Point},
    error::CloudWatchError,
    ports::out::{MetricStore, TopicLookup},
};

mod delete_alarm;
mod get_alarm;
mod list_alarms;
mod list_dashboards;
mod list_metrics;
mod metric_data;
mod put_alarm;
mod put_metric;
mod set_alarm_state;

#[derive(Clone)]
pub struct CloudWatchUseCases {
    store: Arc<dyn MetricStore>,
    topics: Arc<dyn TopicLookup>,
}

impl CloudWatchUseCases {
    pub fn new(store: Arc<dyn MetricStore>, topics: Arc<dyn TopicLookup>) -> Self {
        Self { store, topics }
    }

    /// One alarm by name, metric or composite.
    async fn alarm_named(&self, name: &str) -> Result<FoundAlarm, CloudWatchError> {
        let found = self.store.alarms(Some(&[name.to_owned()])).await?;
        found
            .into_iter()
            .min_by_key(|a| a.alarm.kind as u8)
            .ok_or(CloudWatchError::AlarmNotFound)
    }

    /// One statistic of one metric, per period, oldest first.
    async fn points_of(
        &self,
        query: &MetricQuery,
        seconds: i64,
    ) -> Result<Vec<Point>, CloudWatchError> {
        let mut points = self.store.points(query, seconds).await?;
        points.sort_by(|a, b| a.t.cmp(&b.t));
        Ok(points)
    }
}
