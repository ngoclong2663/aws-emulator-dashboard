use async_trait::async_trait;
use aws_sdk_sfn::types::{
    CloudWatchLogsLogGroup, HistoryEvent as SdkEvent, LogDestination, LogLevel,
    LoggingConfiguration, StateMachineType,
};
use aws_smithy_types::DateTime;
use shared::aws::{AwsClients, Clients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        AliasRoute, Diagnostic, EventDetails, ExecutionRecord, ExecutionSummary, HistoryEvent,
        LoggingInput, MachineAlias, MachineRecord, MachineSummary, MachineVersion, SyncRecord, Tag,
        TestStateRecord, rules::last_part,
    },
    ports::out::{LogStore, R, RoleStore, StatesStore},
};

/// Step Functions answers with epoch seconds; the JavaScript SDK rounds them to milliseconds.
fn iso(d: &DateTime) -> String {
    iso_from_nanos(d.as_nanos())
}

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

/// A field the SDK requires: empty when the emulator left it out, as JavaScript's undefined.
fn required(v: &str) -> Option<String> {
    (!v.is_empty()).then(|| v.to_owned())
}

/// The details object of an event, whatever its name: the fields the console reads.
fn details(e: &SdkEvent) -> EventDetails {
    let mut d = EventDetails::default();
    if let Some(x) = e.state_entered_event_details() {
        d.name = required(x.name());
        d.input = owned(x.input());
    } else if let Some(x) = e.state_exited_event_details() {
        d.name = required(x.name());
        d.output = owned(x.output());
    } else if let Some(x) = e.task_scheduled_event_details() {
        d.parameters = required(x.parameters());
    } else if let Some(x) = e.task_failed_event_details() {
        d.error = owned(x.error());
        d.cause = owned(x.cause());
    } else if let Some(x) = e.task_timed_out_event_details() {
        d.error = owned(x.error());
        d.cause = owned(x.cause());
    } else if let Some(x) = e.task_start_failed_event_details() {
        d.error = owned(x.error());
        d.cause = owned(x.cause());
    } else if let Some(x) = e.task_submit_failed_event_details() {
        d.error = owned(x.error());
        d.cause = owned(x.cause());
    } else if let Some(x) = e.task_succeeded_event_details() {
        d.output = owned(x.output());
    } else if let Some(x) = e
        .map_iteration_started_event_details()
        .or(e.map_iteration_succeeded_event_details())
        .or(e.map_iteration_failed_event_details())
        .or(e.map_iteration_aborted_event_details())
    {
        d.name = owned(x.name());
        d.index = Some(i64::from(x.index()));
    }
    d
}

fn event_of(e: &SdkEvent) -> HistoryEvent {
    HistoryEvent {
        id: e.id(),
        previous_id: Some(e.previous_event_id()).filter(|p| *p != 0),
        kind: e.r#type().as_str().to_owned(),
        timestamp: Some(iso(e.timestamp())),
        details: details(e),
    }
}

fn logging_of(l: &LoggingInput) -> LoggingConfiguration {
    let b = LoggingConfiguration::builder()
        .level(LogLevel::from(l.level.as_str()))
        .include_execution_data(l.include_execution_data);
    match &l.log_group_arn {
        Some(arn) => b
            .destinations(
                LogDestination::builder()
                    .cloud_watch_logs_log_group(
                        CloudWatchLogsLogGroup::builder().log_group_arn(arn).build(),
                    )
                    .build(),
            )
            .build(),
        None => b.build(),
    }
}

/// [`StatesStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsStatesStore {
    aws: AwsClients,
}

impl AwsStatesStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn clients(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

#[async_trait]
impl StatesStore for AwsStatesStore {
    async fn machines(&self) -> R<Vec<MachineSummary>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = c
                .sfn
                .list_state_machines()
                .max_results(1000)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            for m in page.state_machines() {
                out.push(MachineSummary {
                    arn: m.state_machine_arn().to_owned(),
                    name: m.name().to_owned(),
                    kind: required(m.r#type().as_str()).unwrap_or_else(|| "STANDARD".into()),
                    created: Some(iso(m.creation_date())),
                });
            }
            token = page
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() || out.len() >= 5_000 {
                return Ok(out);
            }
        }
    }

    async fn machine(&self, arn: &str) -> R<MachineRecord> {
        let c = self.clients().await?;
        let m = c
            .sfn
            .describe_state_machine()
            .state_machine_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        let logging = m.logging_configuration();
        Ok(MachineRecord {
            arn: required(m.state_machine_arn()),
            name: required(m.name()),
            kind: required(m.r#type().as_str()),
            status: m.status().map(|s| s.as_str().to_owned()),
            created: Some(iso(m.creation_date())),
            description: owned(m.description()),
            role_arn: required(m.role_arn()),
            definition: required(m.definition()),
            log_level: logging
                .and_then(|l| l.level())
                .map(|l| l.as_str().to_owned()),
            include_execution_data: logging.map(|l| l.include_execution_data()),
            log_group_arn: logging
                .and_then(|l| l.destinations().first())
                .and_then(|d| d.cloud_watch_logs_log_group())
                .and_then(|g| owned(g.log_group_arn())),
        })
    }

    async fn executions(&self, arn: &str) -> R<Vec<ExecutionSummary>> {
        let c = self.clients().await?;
        let page = c
            .sfn
            .list_executions()
            .state_machine_arn(arn)
            .max_results(50)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(page
            .executions()
            .iter()
            .map(|e| ExecutionSummary {
                arn: e.execution_arn().to_owned(),
                name: e.name().to_owned(),
                status: required(e.status().as_str()).unwrap_or_else(|| "RUNNING".into()),
                start: Some(iso(e.start_date())),
                stop: e.stop_date().map(iso),
                redrive_count: e.redrive_count().map_or(0, i64::from),
            })
            .collect())
    }

    async fn versions(&self, arn: &str) -> R<Vec<MachineVersion>> {
        let c = self.clients().await?;
        let page = c
            .sfn
            .list_state_machine_versions()
            .state_machine_arn(arn)
            .max_results(50)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(page
            .state_machine_versions()
            .iter()
            .map(|v| MachineVersion {
                arn: v.state_machine_version_arn().to_owned(),
                version: last_part(v.state_machine_version_arn(), ':'),
                created: Some(iso(v.creation_date())),
            })
            .collect())
    }

    async fn aliases(&self, arn: &str) -> R<Vec<String>> {
        let c = self.clients().await?;
        let page = c
            .sfn
            .list_state_machine_aliases()
            .state_machine_arn(arn)
            .max_results(50)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(page
            .state_machine_aliases()
            .iter()
            .map(|a| a.state_machine_alias_arn().to_owned())
            .collect())
    }

    async fn alias(&self, arn: &str) -> R<MachineAlias> {
        let c = self.clients().await?;
        let d = c
            .sfn
            .describe_state_machine_alias()
            .state_machine_alias_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(MachineAlias {
            name: d.name().map_or_else(|| last_part(arn, ':'), str::to_owned),
            arn: arn.to_owned(),
            routes: d
                .routing_configuration()
                .iter()
                .map(|r| AliasRoute {
                    version: last_part(r.state_machine_version_arn(), ':'),
                    weight: i64::from(r.weight()),
                })
                .collect(),
        })
    }

    async fn tags(&self, arn: &str) -> R<Vec<Tag>> {
        let c = self.clients().await?;
        let r = c
            .sfn
            .list_tags_for_resource()
            .resource_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(r.tags()
            .iter()
            .map(|t| Tag {
                key: t.key().unwrap_or_default().to_owned(),
                value: t.value().unwrap_or_default().to_owned(),
            })
            .collect())
    }

    async fn execution(&self, arn: &str) -> R<ExecutionRecord> {
        let c = self.clients().await?;
        let e = c
            .sfn
            .describe_execution()
            .execution_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(ExecutionRecord {
            arn: required(e.execution_arn()),
            name: owned(e.name()),
            machine_arn: required(e.state_machine_arn()),
            status: required(e.status().as_str()),
            start: Some(iso(e.start_date())),
            stop: e.stop_date().map(iso),
            input: owned(e.input()),
            output: owned(e.output()),
            error: owned(e.error()),
            cause: owned(e.cause()),
            redrive_count: e.redrive_count().map(i64::from),
            redrive_status: e.redrive_status().map(|s| s.as_str().to_owned()),
        })
    }

    async fn history(
        &self,
        arn: &str,
        token: Option<String>,
    ) -> R<(Vec<HistoryEvent>, Option<String>)> {
        let c = self.clients().await?;
        let page = c
            .sfn
            .get_execution_history()
            .execution_arn(arn)
            .max_results(1000)
            .set_next_token(token)
            .include_execution_data(true)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((
            page.events().iter().map(event_of).collect(),
            page.next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned),
        ))
    }

    async fn machine_for_execution(&self, arn: &str) -> R<(Option<String>, Option<String>)> {
        let c = self.clients().await?;
        let m = c
            .sfn
            .describe_state_machine_for_execution()
            .execution_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok((required(m.definition()), required(m.role_arn())))
    }

    async fn start(&self, arn: &str, input: &str, name: Option<&str>) -> R<Option<String>> {
        let c = self.clients().await?;
        let r = c
            .sfn
            .start_execution()
            .state_machine_arn(arn)
            .input(input)
            .set_name(owned(name))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(required(r.execution_arn()))
    }

    async fn start_sync(&self, arn: &str, input: &str, name: Option<&str>) -> R<SyncRecord> {
        let c = self.clients().await?;
        let r = c
            .sfn
            .start_sync_execution()
            .state_machine_arn(arn)
            .input(input)
            .set_name(owned(name))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(SyncRecord {
            arn: required(r.execution_arn()),
            status: required(r.status().as_str()),
            output: owned(r.output()),
            error: owned(r.error()),
            cause: owned(r.cause()),
            start: Some(iso(r.start_date())),
            stop: Some(iso(r.stop_date())),
        })
    }

    async fn stop(&self, arn: &str, error: Option<&str>, cause: Option<&str>) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .stop_execution()
            .execution_arn(arn)
            .set_error(owned(error))
            .set_cause(owned(cause))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn redrive(&self, arn: &str) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .redrive_execution()
            .execution_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn send_success(&self, token: &str, output: &str) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .send_task_success()
            .task_token(token)
            .output(output)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn send_failure(&self, token: &str, error: Option<&str>, cause: Option<&str>) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .send_task_failure()
            .task_token(token)
            .set_error(owned(error))
            .set_cause(owned(cause))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn test_state(
        &self,
        definition: &str,
        input: &str,
        role_arn: &str,
    ) -> R<TestStateRecord> {
        let c = self.clients().await?;
        let r = c
            .sfn
            .test_state()
            .definition(definition)
            .input(input)
            .role_arn(role_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(TestStateRecord {
            status: r.status().map(|s| s.as_str().to_owned()),
            output: owned(r.output()),
            error: owned(r.error()),
            cause: owned(r.cause()),
            next_state: owned(r.next_state()),
        })
    }

    async fn validate(&self, definition: &str, kind: &str) -> R<(String, Vec<Diagnostic>)> {
        let c = self.clients().await?;
        let v = c
            .sfn
            .validate_state_machine_definition()
            .definition(definition)
            .r#type(StateMachineType::from(kind))
            .send()
            .await
            .map_err(aws_failure)?;
        let diagnostics = v
            .diagnostics()
            .iter()
            .map(|d| Diagnostic {
                severity: required(d.severity().as_str()).unwrap_or_else(|| "ERROR".into()),
                code: d.code().to_owned(),
                message: d.message().to_owned(),
                location: d.location().unwrap_or_default().to_owned(),
            })
            .collect();
        Ok((v.result().as_str().to_owned(), diagnostics))
    }

    async fn create(
        &self,
        name: &str,
        kind: &str,
        definition: &str,
        role_arn: &str,
        logging: &LoggingInput,
    ) -> R<Option<String>> {
        let c = self.clients().await?;
        let r = c
            .sfn
            .create_state_machine()
            .name(name)
            .r#type(StateMachineType::from(kind))
            .definition(definition)
            .role_arn(role_arn)
            .logging_configuration(logging_of(logging))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(required(r.state_machine_arn()))
    }

    async fn update(
        &self,
        arn: &str,
        definition: &str,
        role_arn: &str,
        logging: &LoggingInput,
    ) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .update_state_machine()
            .state_machine_arn(arn)
            .definition(definition)
            .role_arn(role_arn)
            .logging_configuration(logging_of(logging))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete(&self, arn: &str) -> R<()> {
        let c = self.clients().await?;
        c.sfn
            .delete_state_machine()
            .state_machine_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// [`RoleStore`] backed by IAM.
pub struct AwsRoleStore {
    aws: AwsClients,
}

impl AwsRoleStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl RoleStore for AwsRoleStore {
    async fn exists(&self, name: &str) -> R<bool> {
        let c = self.aws.get().await?;
        match c.iam.get_role().role_name(name).send().await {
            Ok(_) => Ok(true),
            Err(e) => {
                let f = aws_failure(e);
                match f.code.as_deref() {
                    Some("NoSuchEntity" | "NoSuchEntityException") => Ok(false),
                    _ => Err(f.into()),
                }
            }
        }
    }

    async fn simulate(
        &self,
        role_arn: &str,
        actions: &[String],
        resource: &str,
    ) -> R<Vec<(String, String)>> {
        let c = self.aws.get().await?;
        let r = c
            .iam
            .simulate_principal_policy()
            .policy_source_arn(role_arn)
            .set_action_names(Some(actions.to_vec()))
            .resource_arns(resource)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(r.evaluation_results()
            .iter()
            .map(|e| {
                let decision = e.eval_decision().as_str();
                (
                    e.eval_action_name().to_owned(),
                    if decision.is_empty() {
                        "implicitDeny".to_owned()
                    } else {
                        decision.to_owned()
                    },
                )
            })
            .collect())
    }
}

/// [`LogStore`] backed by CloudWatch Logs.
pub struct AwsLogStore {
    aws: AwsClients,
}

impl AwsLogStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl LogStore for AwsLogStore {
    async fn messages(
        &self,
        group: &str,
        start_ms: i64,
        end_ms: Option<i64>,
        limit: i32,
    ) -> R<Vec<String>> {
        let c = self.aws.get().await?;
        let r = c
            .logs
            .filter_log_events()
            .log_group_name(group)
            .start_time(start_ms)
            .set_end_time(end_ms)
            .limit(limit)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(r.events()
            .iter()
            .map(|e| e.message().unwrap_or_default().to_owned())
            .collect())
    }
}
