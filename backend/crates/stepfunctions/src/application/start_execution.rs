use std::time::Duration;

use serde_json::Value;

use super::{MAX_TEXT, R, StepFunctionsUseCases, now_ms, span};
use crate::{
    domain::{
        StartInput, StartResult,
        json::parse,
        rules::{cap, js_string, log_group_of},
    },
    error::states,
};

/// `String(v)` for a value JavaScript finds truthy, or None for a falsy one.
fn truthy_text(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => {
            let f = n.as_f64().unwrap_or(0.0);
            (f != 0.0 && !f.is_nan()).then(|| js_string(f))
        }
        Value::Bool(true) => Some("true".into()),
        Value::Object(_) => Some("[object Object]".into()),
        Value::Array(a) => Some(
            a.iter()
                .map(|x| match x {
                    Value::Null => String::new(),
                    Value::String(s) => s.clone(),
                    other => truthy_text(Some(other)).unwrap_or_else(|| other.to_string()),
                })
                .collect::<Vec<_>>()
                .join(","),
        ),
        _ => None,
    }
}

/// One line of an Express run's log: "TaskStateEntered Double", if the event is the run's.
fn line_of(message: &str, execution_arn: &str) -> Option<String> {
    let m = parse(message).ok()?;
    let m = m.as_object()?;
    if m.get("execution_arn").and_then(Value::as_str) != Some(execution_arn) {
        return None;
    }
    let details = m.get("details").and_then(Value::as_object);
    let parts: Vec<String> = [
        truthy_text(m.get("type")),
        truthy_text(details.and_then(|d| d.get("name"))),
        truthy_text(details.and_then(|d| d.get("error"))),
    ]
    .into_iter()
    .flatten()
    .collect();
    Some(parts.join(" "))
}

impl StepFunctionsUseCases {
    /// An Express run's events from its log group, as "TaskStateEntered Double" lines. The logs
    /// arrive a moment after the run: up to four tries, half a second apart.
    async fn express_log(
        &self,
        group_arn: Option<&str>,
        execution_arn: &str,
        since: i64,
    ) -> Vec<String> {
        let Some(group) = log_group_of(group_arn) else {
            return vec![];
        };
        for _ in 0..4 {
            let Ok(messages) = self.logs.messages(&group, since - 2_000, None, 1000).await else {
                return vec![];
            };
            let lines: Vec<String> = messages
                .iter()
                .filter_map(|m| line_of(m, execution_arn))
                .collect();
            if !lines.is_empty() {
                return lines;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        vec![]
    }

    /// Starts an execution: an Express state machine runs synchronously, with its result and log
    /// lines here.
    #[tracing::instrument(skip(self, b), fields(arn = %b.arn))]
    pub async fn start_execution(&self, b: &StartInput) -> R<StartResult> {
        let m = self.store.machine(&b.arn).await.map_err(states)?;
        if m.kind.as_deref() == Some("EXPRESS") {
            let since = now_ms();
            let r = self
                .store
                .start_sync(&b.arn, &b.input, b.name.as_deref())
                .await
                .map_err(states)?;
            let arn = r.arn.clone().unwrap_or_default();
            let logged = m
                .log_level
                .as_deref()
                .is_some_and(|l| !l.is_empty() && l != "OFF");
            let log = if logged {
                self.express_log(m.log_group_arn.as_deref(), &arn, since)
                    .await
            } else {
                vec![]
            };
            return Ok(StartResult {
                arn,
                sync: true,
                status: r.status,
                output: cap(r.output, MAX_TEXT),
                error: r.error,
                cause: cap(r.cause, MAX_TEXT),
                ms: span(r.start.as_deref(), r.stop.as_deref()),
                log,
            });
        }
        let arn = self
            .store
            .start(&b.arn, &b.input, b.name.as_deref())
            .await
            .map_err(states)?;
        Ok(StartResult {
            arn: arn.unwrap_or_default(),
            sync: false,
            status: Some("RUNNING".into()),
            output: None,
            error: None,
            cause: None,
            ms: None,
            log: vec![],
        })
    }
}
