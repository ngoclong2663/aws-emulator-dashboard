use std::time::{Duration, SystemTime};

use async_trait::async_trait;
use aws_sdk_cloudwatch::types::{Dimension, Metric, MetricDataQuery, MetricStat};
use aws_sdk_eventbridge::{
    primitives::DateTime,
    types::{PutEventsRequestEntry, Target as AwsTarget},
};
use aws_sdk_scheduler::types::FlexibleTimeWindowMode;
use aws_sdk_sqs::types::QueueAttributeName;
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        Archive, Bus, Event, RawTarget, ResourcePolicy, Rule, Schedule, ScheduleDetails,
        rules::failures,
    },
    error::EventsError,
    ports::out::EventStore,
};

type R<T> = Result<T, EventsError>;

const HOUR: Duration = Duration::from_secs(3600);
const MINUTE: Duration = Duration::from_secs(60);

/// [`EventStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsEventStore {
    aws: AwsClients,
}

impl AwsEventStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn text(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.is_empty()).map(str::to_owned)
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_nanos(d.as_nanos()))
}

/// Every page of a call that takes and returns a token.
macro_rules! pages {
    ($request:expr, $items:ident) => {{
        let request = $request;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = request.clone().set_next_token(token);
            let out = call.send().await.map_err(aws_failure)?;
            all.extend(out.$items().iter().cloned());
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                break all;
            }
        }
    }};
}

fn target(t: &AwsTarget) -> RawTarget {
    let retry = t.retry_policy();
    let transformer = t.input_transformer().map(|x| {
        let paths = x.input_paths_map().into_iter().flatten();
        (
            paths.map(|(k, v)| (k.clone(), v.clone())).collect(),
            x.input_template().to_owned(),
        )
    });
    RawTarget {
        id: t.id().to_owned(),
        arn: t.arn().to_owned(),
        role_arn: text(t.role_arn()),
        input: t.input().map(str::to_owned),
        input_path: t.input_path().map(str::to_owned),
        transformer,
        dead_letter_arn: text(t.dead_letter_config().and_then(|d| d.arn())),
        retry_attempts: retry.and_then(|r| r.maximum_retry_attempts()),
        max_age_seconds: retry.and_then(|r| r.maximum_event_age_in_seconds()),
    }
}

#[async_trait]
impl EventStore for AwsEventStore {
    async fn buses(&self) -> R<Vec<Bus>> {
        let aws = self.aws.get().await?;
        let found = pages!(aws.eventbridge.list_event_buses(), event_buses);
        let bus = |b: &aws_sdk_eventbridge::types::EventBus| Bus {
            name: owned(b.name()),
            arn: owned(b.arn()),
            description: text(b.description()),
            rule_count: 0,
            has_policy: text(b.policy()).is_some(),
            created_at: iso(b.creation_time()),
        };
        Ok(found.iter().map(bus).collect())
    }

    async fn bus_arn(&self, bus: &str) -> R<String> {
        let aws = self.aws.get().await?;
        let call = aws.eventbridge.describe_event_bus().name(bus);
        Ok(owned(call.send().await.map_err(aws_failure)?.arn()))
    }

    async fn rules(&self, bus: &str) -> R<Vec<Rule>> {
        let aws = self.aws.get().await?;
        let found = pages!(aws.eventbridge.list_rules().event_bus_name(bus), rules);
        let rule = |r: &aws_sdk_eventbridge::types::Rule| Rule {
            name: owned(r.name()),
            bus: bus.to_owned(),
            arn: owned(r.arn()),
            description: text(r.description()),
            state: owned(r.state().map(|s| s.as_str())),
            pattern: text(r.event_pattern()),
            schedule: text(r.schedule_expression()),
            managed_by: text(r.managed_by()),
        };
        Ok(found.iter().map(rule).collect())
    }

    async fn rule(&self, bus: &str, name: &str) -> R<(Rule, Option<String>)> {
        let aws = self.aws.get().await?;
        let call = aws.eventbridge.describe_rule();
        let r = call.event_bus_name(bus).name(name).send().await;
        let r = r.map_err(aws_failure)?;
        let rule = Rule {
            name: owned(r.name()),
            bus: bus.to_owned(),
            arn: owned(r.arn()),
            description: text(r.description()),
            state: owned(r.state().map(|s| s.as_str())),
            pattern: text(r.event_pattern()),
            schedule: text(r.schedule_expression()),
            managed_by: text(r.managed_by()),
        };
        Ok((rule, text(r.role_arn())))
    }

    async fn targets(&self, bus: &str, rule: &str) -> R<Vec<RawTarget>> {
        let aws = self.aws.get().await?;
        let call = aws.eventbridge.list_targets_by_rule();
        let found = pages!(call.event_bus_name(bus).rule(rule), targets);
        Ok(found.iter().map(target).collect())
    }

    async fn failed_last_hour(&self, bus: &str, rule: &str) -> Option<i64> {
        let aws = self.aws.get().await.ok()?;
        let now = SystemTime::now();
        let dimension = |name: &str, value: &str| Dimension::builder().name(name).value(value);
        let query = |id: &str, name: &str| {
            let metric = Metric::builder()
                .namespace("AWS/Events")
                .metric_name(name)
                .dimensions(dimension("EventBusName", bus).build())
                .dimensions(dimension("RuleName", rule).build())
                .build();
            let stat = MetricStat::builder().metric(metric).period(60).stat("Sum");
            MetricDataQuery::builder()
                .id(id)
                .metric_stat(stat.build())
                .build()
        };
        let call = aws
            .cloudwatch
            .get_metric_data()
            .start_time((now - HOUR).into())
            .end_time((now + MINUTE).into())
            .metric_data_queries(query("failed", "FailedInvocations"))
            .metric_data_queries(query("attempts", "InvocationAttempts"))
            .metric_data_queries(query("successes", "SuccessfulInvocationAttempts"));
        let out = call.send().await.ok()?;
        let total = |id: &str| {
            let found = out.metric_data_results().iter();
            let values = found
                .filter(|r| r.id() == Some(id))
                .flat_map(|r| r.values());
            values.sum::<f64>() as i64
        };
        failures(total("failed"), total("attempts"), total("successes"))
    }

    /// No policy at all is `Text(None)`: nothing may call the function.
    async fn function_policy(&self, function: &str) -> R<ResourcePolicy> {
        let aws = self.aws.get().await?;
        let call = aws
            .lambda
            .get_function_configuration()
            .function_name(function);
        let found = async {
            call.send().await.map_err(aws_failure)?;
            let call = aws.lambda.get_policy().function_name(function);
            match call.send().await.map_err(aws_failure) {
                Ok(out) => Ok(ResourcePolicy::Text(out.policy().map(str::to_owned))),
                Err(f) if f.code.as_deref() == Some("ResourceNotFoundException") => {
                    Ok(ResourcePolicy::Text(None))
                }
                Err(f) => Err(f),
            }
        };
        match found.await {
            Ok(policy) => Ok(policy),
            Err(f) => match f.code.as_deref() {
                Some("ResourceNotFoundException") => Ok(ResourcePolicy::Missing),
                Some("AccessDenied" | "AccessDeniedException") => Ok(ResourcePolicy::Unreadable),
                _ => Err(EventsError::Aws(f)),
            },
        }
    }

    async fn queue_policy(&self, queue: &str) -> R<ResourcePolicy> {
        let aws = self.aws.get().await?;
        let found = async {
            let call = aws.sqs.get_queue_url().queue_name(queue);
            let url = owned(call.send().await.map_err(aws_failure)?.queue_url());
            let call = aws.sqs.get_queue_attributes().queue_url(url);
            let call = call.attribute_names(QueueAttributeName::Policy);
            let out = call.send().await.map_err(aws_failure)?;
            let policy = out
                .attributes()
                .and_then(|a| a.get(&QueueAttributeName::Policy));
            Ok(policy.cloned())
        };
        match found.await {
            Ok(policy) => Ok(ResourcePolicy::Text(policy)),
            Err(f) => {
                let failure: shared::aws::AwsFailure = f;
                match failure.code.as_deref() {
                    Some("QueueDoesNotExist" | "AWS.SimpleQueueService.NonExistentQueue") => {
                        Ok(ResourcePolicy::Missing)
                    }
                    // A policy may deny the console itself.
                    Some("AccessDenied" | "AccessDeniedException") => {
                        Ok(ResourcePolicy::Unreadable)
                    }
                    _ => Err(failure.into()),
                }
            }
        }
    }

    async fn pattern_matches(&self, pattern: &str, event: &str) -> R<bool> {
        let aws = self.aws.get().await?;
        let call = aws.eventbridge.test_event_pattern();
        let out = call.event_pattern(pattern).event(event).send().await;
        Ok(out.map_err(aws_failure)?.result())
    }

    async fn send(&self, event: &Event) -> R<String> {
        let aws = self.aws.get().await?;
        let entry = PutEventsRequestEntry::builder()
            .event_bus_name(&event.bus)
            .source(&event.source)
            .detail_type(&event.detail_type)
            .detail(&event.detail)
            .build();
        let out = aws.eventbridge.put_events().entries(entry).send().await;
        let out = out.map_err(aws_failure)?;
        let result = out.entries().first();
        let reason = result.and_then(|e| e.error_message());
        result
            .and_then(|e| text(e.event_id()))
            .ok_or_else(|| EventsError::Refused(reason.unwrap_or("The event was refused").into()))
    }

    async fn archives(&self) -> R<Vec<Archive>> {
        let aws = self.aws.get().await?;
        let found = pages!(aws.eventbridge.list_archives(), archives);
        let mut all = Vec::new();
        for listed in found {
            // Only the details have the pattern.
            let call = aws.eventbridge.describe_archive();
            let out = call.set_archive_name(listed.archive_name).send().await;
            let a = out.map_err(aws_failure)?;
            let source = a.event_source_arn().unwrap_or_default();
            all.push(Archive {
                name: owned(a.archive_name()),
                bus: owned(source.split(":event-bus/").nth(1)),
                state: owned(a.state().map(|s| s.as_str())),
                pattern: text(a.event_pattern()),
                retention_days: a.retention_days().unwrap_or(0),
                size_bytes: a.size_bytes(),
                event_count: a.event_count(),
                created_at: iso(a.creation_time()),
            });
        }
        Ok(all)
    }

    async fn schedule_names(&self, group: Option<&str>) -> R<Vec<(String, String)>> {
        let aws = self.aws.get().await?;
        let call = aws.scheduler.list_schedules();
        let found = pages!(call.set_group_name(group.map(str::to_owned)), schedules);
        Ok(found
            .iter()
            .map(|s| (owned(s.group_name()), owned(s.name())))
            .collect())
    }

    async fn schedule(&self, group: &str, name: &str) -> R<ScheduleDetails> {
        let aws = self.aws.get().await?;
        let call = aws.scheduler.get_schedule().group_name(group).name(name);
        let s = call.send().await.map_err(aws_failure)?;
        let target = s.target();
        let retry = target.and_then(|t| t.retry_policy());
        let window = s
            .flexible_time_window()
            .filter(|w| *w.mode() == FlexibleTimeWindowMode::Flexible);
        Ok(ScheduleDetails {
            schedule: Schedule {
                name: owned(s.name()),
                group: owned(s.group_name()),
                arn: owned(s.arn()),
                state: owned(s.state().map(|x| x.as_str())),
                expression: owned(s.schedule_expression()),
                timezone: text(s.schedule_expression_timezone()).unwrap_or_else(|| "UTC".into()),
                target_arn: owned(target.map(|t| t.arn())),
                created_at: iso(s.creation_date()),
            },
            description: text(s.description()),
            start_at: iso(s.start_date()),
            end_at: iso(s.end_date()),
            flexible_minutes: window.and_then(|w| w.maximum_window_in_minutes()),
            after_completion: s
                .action_after_completion()
                .map_or("NONE", |a| a.as_str())
                .to_owned(),
            role_arn: owned(target.map(|t| t.role_arn())),
            has_input: target.and_then(|t| text(t.input())).is_some(),
            dead_letter_arn: text(
                target
                    .and_then(|t| t.dead_letter_config())
                    .and_then(|d| d.arn()),
            ),
            retry_attempts: retry.and_then(|r| r.maximum_retry_attempts()),
            max_age_seconds: retry.and_then(|r| r.maximum_event_age_in_seconds()),
            modified_at: iso(s.last_modification_date()),
            input: target.and_then(|t| t.input()).map(str::to_owned),
        })
    }
}
