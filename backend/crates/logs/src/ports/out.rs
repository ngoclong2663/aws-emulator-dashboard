use async_trait::async_trait;

use crate::{
    domain::{
        EventPage, LogEvent, LogGroup, LogStream, MetricFilter, MetricFilterInput, QueryResults,
        SubscriptionFilter,
    },
    error::LogsError,
};

type R<T> = Result<T, LogsError>;

/// What the module needs from CloudWatch Logs. Lists are in the order the service sends them.
#[async_trait]
pub trait LogStore: Send + Sync + 'static {
    /// Every log group, or those whose name starts with `prefix`.
    async fn groups(&self, prefix: Option<&str>) -> R<Vec<LogGroup>>;
    /// Every metric filter of a group.
    async fn metric_filters(&self, group: &str) -> R<Vec<MetricFilter>>;
    /// The names of a group's metric filters starting with `prefix`: one page.
    async fn metric_filter_names(&self, group: &str, prefix: &str) -> R<Vec<String>>;
    async fn subscription_filters(&self, group: &str) -> R<Vec<SubscriptionFilter>>;
    /// The streams with the latest events, up to `limit`.
    async fn streams(&self, group: &str, limit: i32) -> R<Vec<LogStream>>;
    /// A stream's latest events, up to `limit`; `stream` names their stream.
    async fn stream_events(&self, group: &str, stream: &str, limit: i32) -> R<Vec<LogEvent>>;
    /// One page of FilterLogEvents.
    async fn filter_events(
        &self,
        group: &str,
        pattern: Option<&str>,
        start_ms: i64,
        token: Option<String>,
        limit: i32,
    ) -> R<EventPage>;
    /// The query's ID; times in seconds.
    async fn start_query(&self, groups: &[String], query: &str, start: i64, end: i64) -> R<String>;
    async fn query_results(&self, query_id: &str) -> R<QueryResults>;
    async fn put_metric_filter(&self, input: &MetricFilterInput) -> R<()>;
    async fn delete_metric_filter(&self, group: &str, name: &str) -> R<()>;
    async fn put_retention(&self, group: &str, days: i32) -> R<()>;
    async fn delete_retention(&self, group: &str) -> R<()>;
}
