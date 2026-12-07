use async_trait::async_trait;

use crate::{
    domain::{
        AlarmInput, Dashboard, Datum, Dimension, FoundAlarm, HistoryItem, KeptSettings, Metric,
        MetricQuery, Point, StateChange, Subscription,
    },
    error::CloudWatchError,
};

type R<T> = Result<T, CloudWatchError>;

/// What the module needs from CloudWatch. Lists are in the order CloudWatch sends them; dimensions
/// are as sent.
#[async_trait]
pub trait MetricStore: Send + Sync + 'static {
    /// Every page of ListMetrics, in one namespace or all.
    async fn metrics(&self, namespace: Option<&str>) -> R<Vec<Metric>>;
    /// One GetMetricData call over the last `seconds` (and the next minute), oldest first.
    async fn points(&self, query: &MetricQuery, seconds: i64) -> R<Vec<Point>>;
    /// The unit of the metric's newest datapoint of the last 24 hours (GetMetricStatistics,
    /// hourly sample counts); None when it has none.
    async fn latest_unit(
        &self,
        namespace: &str,
        name: &str,
        dimensions: &[Dimension],
    ) -> R<Option<String>>;
    async fn put_metric(&self, datum: &Datum) -> R<()>;
    /// Metric and composite alarms, all of them or those named; each page's metric alarms first.
    async fn alarms(&self, names: Option<&[String]>) -> R<Vec<FoundAlarm>>;
    /// The latest 20 items, newest first.
    async fn history(&self, name: &str) -> R<Vec<HistoryItem>>;
    async fn set_state(&self, change: &StateChange) -> R<()>;
    async fn put_alarm(&self, input: &AlarmInput, kept: &KeptSettings) -> R<()>;
    async fn delete_alarm(&self, name: &str) -> R<()>;
    async fn dashboards(&self) -> R<Vec<Dashboard>>;
}

/// An SNS topic's subscriptions, each with its delivery check.
#[async_trait]
pub trait TopicLookup: Send + Sync + 'static {
    /// None: the topic doesn't exist.
    async fn subscriptions(&self, arn: &str) -> R<Option<Vec<Subscription>>>;
}
