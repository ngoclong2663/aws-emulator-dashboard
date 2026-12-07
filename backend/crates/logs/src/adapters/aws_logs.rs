use async_trait::async_trait;
use aws_sdk_cloudwatchlogs::types::{
    LogGroup as AwsLogGroup, MetricTransformation, OrderBy, QueryStatus,
};
use shared::aws::{AwsClients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        EventPage, LogEvent, LogGroup, LogStream, MetricFilter, MetricFilterInput, QueryResults,
        ResultField, SubscriptionFilter, rules,
    },
    error::LogsError,
    ports::out::LogStore,
};

type R<T> = Result<T, LogsError>;

/// [`LogStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsLogStore {
    aws: AwsClients,
}

impl AwsLogStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

/// Every page of a call with an SDK paginator.
macro_rules! paginated {
    ($request:expr) => {
        $request
            .into_paginator()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

fn at(ms: Option<i64>) -> Option<String> {
    ms.map(iso_from_millis)
}

fn text(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn group_of(g: &AwsLogGroup) -> LogGroup {
    LogGroup {
        name: text(g.log_group_name()),
        arn: rules::group_arn(g.arn().unwrap_or_default()),
        retention_days: g.retention_in_days(),
        stored_bytes: g.stored_bytes().unwrap_or(0),
        created_at: at(g.creation_time()),
        kms_key_id: g.kms_key_id().filter(|k| !k.is_empty()).map(str::to_owned),
        metric_filters: i64::from(g.metric_filter_count().unwrap_or(0)),
    }
}

#[async_trait]
impl LogStore for AwsLogStore {
    async fn groups(&self, prefix: Option<&str>) -> R<Vec<LogGroup>> {
        let c = self.aws.get().await?;
        let pages = paginated!(
            c.logs
                .describe_log_groups()
                .set_log_group_name_prefix(prefix.map(str::to_owned))
        );
        Ok(pages
            .iter()
            .flat_map(|p| p.log_groups())
            .map(group_of)
            .collect())
    }

    async fn metric_filters(&self, group: &str) -> R<Vec<MetricFilter>> {
        let c = self.aws.get().await?;
        let pages = paginated!(c.logs.describe_metric_filters().log_group_name(group));
        Ok(pages
            .iter()
            .flat_map(|p| p.metric_filters())
            .map(|f| {
                let t: Option<&MetricTransformation> = f.metric_transformations().first();
                MetricFilter {
                    name: text(f.filter_name()),
                    pattern: text(f.filter_pattern()),
                    namespace: t
                        .map(|t| t.metric_namespace().to_owned())
                        .unwrap_or_default(),
                    metric_name: t.map(|t| t.metric_name().to_owned()).unwrap_or_default(),
                    value: t.map(|t| t.metric_value().to_owned()).unwrap_or_default(),
                    default_value: t.and_then(MetricTransformation::default_value),
                }
            })
            .collect())
    }

    async fn metric_filter_names(&self, group: &str, prefix: &str) -> R<Vec<String>> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .describe_metric_filters()
            .log_group_name(group)
            .filter_name_prefix(prefix)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .metric_filters()
            .iter()
            .map(|f| text(f.filter_name()))
            .collect())
    }

    async fn subscription_filters(&self, group: &str) -> R<Vec<SubscriptionFilter>> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .describe_subscription_filters()
            .log_group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .subscription_filters()
            .iter()
            .map(|s| SubscriptionFilter {
                name: text(s.filter_name()),
                pattern: text(s.filter_pattern()),
                destination: text(s.destination_arn()),
            })
            .collect())
    }

    async fn streams(&self, group: &str, limit: i32) -> R<Vec<LogStream>> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .describe_log_streams()
            .log_group_name(group)
            .order_by(OrderBy::LastEventTime)
            .descending(true)
            .limit(limit)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .log_streams()
            .iter()
            .map(|s| LogStream {
                name: text(s.log_stream_name()),
                first_event_at: at(s.first_event_timestamp()),
                last_event_at: at(s.last_event_timestamp().or(s.last_ingestion_time())),
            })
            .collect())
    }

    async fn stream_events(&self, group: &str, stream: &str, limit: i32) -> R<Vec<LogEvent>> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .get_log_events()
            .log_group_name(group)
            .log_stream_name(stream)
            .start_from_head(false)
            .limit(limit)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .events()
            .iter()
            .map(|e| LogEvent {
                t: at(e.timestamp()).unwrap_or_default(),
                message: text(e.message()),
                stream: Some(stream.to_owned()),
            })
            .collect())
    }

    async fn filter_events(
        &self,
        group: &str,
        pattern: Option<&str>,
        start_ms: i64,
        token: Option<String>,
        limit: i32,
    ) -> R<EventPage> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .filter_log_events()
            .log_group_name(group)
            .set_filter_pattern(pattern.map(str::to_owned))
            .start_time(start_ms)
            .set_next_token(token)
            .limit(limit)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(EventPage {
            events: out
                .events()
                .iter()
                .map(|e| LogEvent {
                    t: at(e.timestamp()).unwrap_or_default(),
                    message: text(e.message()),
                    stream: e.log_stream_name().map(str::to_owned),
                })
                .collect(),
            next_token: out.next_token().map(str::to_owned),
        })
    }

    async fn start_query(&self, groups: &[String], query: &str, start: i64, end: i64) -> R<String> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .start_query()
            .set_log_group_names(Some(groups.to_vec()))
            .query_string(query)
            .start_time(start)
            .end_time(end)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(text(out.query_id()))
    }

    async fn query_results(&self, query_id: &str) -> R<QueryResults> {
        let c = self.aws.get().await?;
        let out = c
            .logs
            .get_query_results()
            .query_id(query_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(QueryResults {
            status: out
                .status()
                .map(QueryStatus::as_str)
                .unwrap_or("Unknown")
                .to_owned(),
            results: out
                .results()
                .iter()
                .map(|row| {
                    row.iter()
                        .map(|f| ResultField {
                            field: f.field().map(str::to_owned),
                            value: f.value().map(str::to_owned),
                        })
                        .collect()
                })
                .collect(),
            matched: out.statistics().map(|s| s.records_matched()),
            scanned: out.statistics().map(|s| s.records_scanned()),
        })
    }

    async fn put_metric_filter(&self, input: &MetricFilterInput) -> R<()> {
        let c = self.aws.get().await?;
        let t = MetricTransformation::builder()
            .metric_namespace(&input.namespace)
            .metric_name(&input.metric_name)
            .metric_value(&input.value)
            .set_default_value(input.default_value)
            .build()
            .map_err(|e| aws_failure_of(e.to_string()))?;
        c.logs
            .put_metric_filter()
            .log_group_name(&input.group)
            .filter_name(&input.name)
            .filter_pattern(&input.pattern)
            .metric_transformations(t)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_metric_filter(&self, group: &str, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.logs
            .delete_metric_filter()
            .log_group_name(group)
            .filter_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_retention(&self, group: &str, days: i32) -> R<()> {
        let c = self.aws.get().await?;
        c.logs
            .put_retention_policy()
            .log_group_name(group)
            .retention_in_days(days)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_retention(&self, group: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.logs
            .delete_retention_policy()
            .log_group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// A request the SDK refused to build, as a failure without a code.
fn aws_failure_of(message: String) -> LogsError {
    LogsError::Aws(shared::aws::AwsFailure {
        code: None,
        status: None,
        message,
        network: false,
    })
}
