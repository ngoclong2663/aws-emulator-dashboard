use std::time::{Duration, SystemTime};

use async_trait::async_trait;
use aws_sdk_cloudwatch::types::{
    AlarmType, ComparisonOperator, CompositeAlarm, Dimension as AwsDimension, Metric as AwsMetric,
    MetricAlarm, MetricDataQuery, MetricDatum, MetricStat, ScanBy, StandardUnit, StateValue,
    Statistic,
};
use aws_smithy_types::DateTime;
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        Alarm, AlarmInput, AlarmKind, AlarmMetric, AlarmState, Dashboard, Datum, Dimension,
        FoundAlarm, HistoryItem, KeptSettings, Metric, MetricQuery, Point, StateChange,
        rules::{self, HISTORY_MAX},
    },
    error::CloudWatchError,
    ports::out::MetricStore,
};

type R<T> = Result<T, CloudWatchError>;

/// [`MetricStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsMetricStore {
    aws: AwsClients,
}

impl AwsMetricStore {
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

fn iso(d: Option<&DateTime>) -> Option<String> {
    d.map(|d| iso_from_nanos(d.as_nanos()))
}

fn text(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn dimensions_of(d: &[AwsDimension]) -> Vec<Dimension> {
    d.iter()
        .map(|x| Dimension {
            name: text(x.name()),
            value: text(x.value()),
        })
        .collect()
}

fn to_aws(d: &[Dimension]) -> Vec<AwsDimension> {
    d.iter()
        .map(|x| {
            AwsDimension::builder()
                .name(&x.name)
                .value(&x.value)
                .build()
        })
        .collect()
}

fn metric_alarm_of(a: &MetricAlarm) -> Alarm {
    let filled = |v: Option<&str>| v.is_some_and(|s| !s.is_empty());
    let single = filled(a.metric_name()) && filled(a.namespace()) && a.period().unwrap_or(0) != 0;
    Alarm {
        name: text(a.alarm_name()),
        arn: text(a.alarm_arn()),
        kind: AlarmKind::Metric,
        state: AlarmState::parse(a.state_value().map(StateValue::as_str)),
        reason: text(a.state_reason()),
        updated_at: iso(a.state_updated_timestamp()),
        metric: single.then(|| AlarmMetric {
            namespace: text(a.namespace()),
            name: text(a.metric_name()),
            dimensions: rules::sorted(dimensions_of(a.dimensions())),
            stat: a
                .statistic()
                .map(|s| s.as_str().to_owned())
                .or_else(|| a.extended_statistic().map(str::to_owned))
                .unwrap_or_else(|| "Average".to_owned()),
            period: a.period().unwrap_or(60),
        }),
        comparison: a.comparison_operator().map(|c| c.as_str().to_owned()),
        threshold: a.threshold(),
        evaluation_periods: a.evaluation_periods(),
        datapoints_to_alarm: a.datapoints_to_alarm().or(a.evaluation_periods()),
        treat_missing: Some(a.treat_missing_data().unwrap_or("missing").to_owned()),
        rule: None,
        actions_enabled: a.actions_enabled() != Some(false),
        alarm_actions: a.alarm_actions().to_vec(),
        ok_actions: a.ok_actions().to_vec(),
        insufficient_actions: a.insufficient_data_actions().to_vec(),
    }
}

fn composite_alarm_of(a: &CompositeAlarm) -> Alarm {
    Alarm {
        name: text(a.alarm_name()),
        arn: text(a.alarm_arn()),
        kind: AlarmKind::Composite,
        state: AlarmState::parse(a.state_value().map(StateValue::as_str)),
        reason: text(a.state_reason()),
        updated_at: iso(a.state_updated_timestamp()),
        metric: None,
        comparison: None,
        threshold: None,
        evaluation_periods: None,
        datapoints_to_alarm: None,
        treat_missing: None,
        rule: Some(text(a.alarm_rule())),
        actions_enabled: a.actions_enabled() != Some(false),
        alarm_actions: a.alarm_actions().to_vec(),
        ok_actions: a.ok_actions().to_vec(),
        insufficient_actions: a.insufficient_data_actions().to_vec(),
    }
}

#[async_trait]
impl MetricStore for AwsMetricStore {
    async fn metrics(&self, namespace: Option<&str>) -> R<Vec<Metric>> {
        let c = self.aws.get().await?;
        let pages = paginated!(
            c.cloudwatch
                .list_metrics()
                .set_namespace(namespace.map(str::to_owned))
        );
        Ok(pages
            .iter()
            .flat_map(|p| p.metrics())
            .map(|m| Metric {
                namespace: text(m.namespace()),
                name: text(m.metric_name()),
                dimensions: dimensions_of(m.dimensions()),
            })
            .collect())
    }

    async fn points(&self, query: &MetricQuery, seconds: i64) -> R<Vec<Point>> {
        let c = self.aws.get().await?;
        let now = SystemTime::now();
        let back = Duration::from_secs(u64::try_from(seconds).unwrap_or(0));
        let metric = AwsMetric::builder()
            .namespace(&query.namespace)
            .metric_name(&query.name)
            .set_dimensions(Some(to_aws(&query.dimensions)))
            .build();
        let stat = MetricStat::builder()
            .metric(metric)
            .period(query.period)
            .stat(&query.stat)
            .build();
        let one = MetricDataQuery::builder().id("m").metric_stat(stat).build();
        let out = c
            .cloudwatch
            .get_metric_data()
            .start_time((now - back).into())
            .end_time((now + Duration::from_secs(60)).into())
            .metric_data_queries(one)
            .scan_by(ScanBy::TimestampAscending)
            .send()
            .await
            .map_err(aws_failure)?;
        let Some(r) = out.metric_data_results().first() else {
            return Ok(vec![]);
        };
        Ok(r.timestamps()
            .iter()
            .enumerate()
            .map(|(i, t)| Point {
                t: iso_from_nanos(t.as_nanos()),
                v: r.values().get(i).copied().unwrap_or(0.0),
            })
            .collect())
    }

    async fn latest_unit(
        &self,
        namespace: &str,
        name: &str,
        dimensions: &[Dimension],
    ) -> R<Option<String>> {
        let c = self.aws.get().await?;
        let now = SystemTime::now();
        let out = c
            .cloudwatch
            .get_metric_statistics()
            .namespace(namespace)
            .metric_name(name)
            .set_dimensions(Some(to_aws(dimensions)))
            .start_time((now - Duration::from_secs(86_400)).into())
            .end_time((now + Duration::from_secs(60)).into())
            .period(3600)
            .statistics(Statistic::SampleCount)
            .send()
            .await
            .map_err(aws_failure)?;
        let mut points: Vec<_> = out.datapoints().iter().collect();
        // Newest first (a stable sort, as the console's); no time counts as the oldest.
        points.sort_by_key(|p| {
            std::cmp::Reverse(p.timestamp().map_or(0, |t| t.to_millis().unwrap_or(0)))
        });
        Ok(points
            .first()
            .and_then(|p| p.unit())
            .map(|u| u.as_str().to_owned()))
    }

    async fn put_metric(&self, datum: &Datum) -> R<()> {
        let c = self.aws.get().await?;
        let one = MetricDatum::builder()
            .metric_name(&datum.name)
            .set_dimensions(Some(to_aws(&datum.dimensions)))
            .value(datum.value)
            .set_unit(datum.unit.as_deref().map(StandardUnit::from))
            .timestamp(SystemTime::now().into())
            .build();
        c.cloudwatch
            .put_metric_data()
            .namespace(&datum.namespace)
            .metric_data(one)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn alarms(&self, names: Option<&[String]>) -> R<Vec<FoundAlarm>> {
        let c = self.aws.get().await?;
        let pages = paginated!(
            c.cloudwatch
                .describe_alarms()
                .alarm_types(AlarmType::MetricAlarm)
                .alarm_types(AlarmType::CompositeAlarm)
                .set_alarm_names(names.map(<[String]>::to_vec))
        );
        let mut out = Vec::new();
        for p in &pages {
            out.extend(p.metric_alarms().iter().map(|a| FoundAlarm {
                alarm: metric_alarm_of(a),
                description: text(a.alarm_description()),
            }));
            out.extend(p.composite_alarms().iter().map(|a| FoundAlarm {
                alarm: composite_alarm_of(a),
                description: text(a.alarm_description()),
            }));
        }
        Ok(out)
    }

    async fn history(&self, name: &str) -> R<Vec<HistoryItem>> {
        let c = self.aws.get().await?;
        let out = c
            .cloudwatch
            .describe_alarm_history()
            .alarm_name(name)
            .max_records(HISTORY_MAX)
            .scan_by(ScanBy::TimestampDescending)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .alarm_history_items()
            .iter()
            .map(|h| HistoryItem {
                at: iso(h.timestamp()),
                kind: h
                    .history_item_type()
                    .map(|t| t.as_str().to_owned())
                    .unwrap_or_default(),
                summary: text(h.history_summary()),
            })
            .collect())
    }

    async fn set_state(&self, change: &StateChange) -> R<()> {
        let c = self.aws.get().await?;
        c.cloudwatch
            .set_alarm_state()
            .alarm_name(&change.name)
            .state_value(StateValue::from(change.state.as_str()))
            .state_reason(&change.reason)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_alarm(&self, input: &AlarmInput, kept: &KeptSettings) -> R<()> {
        let c = self.aws.get().await?;
        let description = Some(input.description.clone()).filter(|d| !d.is_empty());
        c.cloudwatch
            .put_metric_alarm()
            .alarm_name(&input.name)
            .set_alarm_description(description)
            .namespace(&input.namespace)
            .metric_name(&input.metric_name)
            .set_dimensions(Some(to_aws(&input.dimensions)))
            .statistic(Statistic::from(input.stat.as_str()))
            .period(input.period)
            .comparison_operator(ComparisonOperator::from(input.comparison.as_str()))
            .threshold(input.threshold)
            .evaluation_periods(input.evaluation_periods)
            .datapoints_to_alarm(input.datapoints_to_alarm)
            .treat_missing_data(&input.treat_missing)
            .actions_enabled(kept.actions_enabled)
            .set_alarm_actions(Some(input.alarm_actions.clone()))
            .set_ok_actions(Some(input.ok_actions.clone()))
            .set_insufficient_data_actions(Some(kept.insufficient_actions.clone()))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_alarm(&self, name: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.cloudwatch
            .delete_alarms()
            .alarm_names(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn dashboards(&self) -> R<Vec<Dashboard>> {
        let c = self.aws.get().await?;
        let pages = paginated!(c.cloudwatch.list_dashboards());
        Ok(pages
            .iter()
            .flat_map(|p| p.dashboard_entries())
            .map(|d| Dashboard {
                name: text(d.dashboard_name()),
                size: d.size().unwrap_or(0),
                modified_at: iso(d.last_modified()),
            })
            .collect())
    }
}
