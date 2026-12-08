use super::{MAX_TEXT, R, StepFunctionsUseCases, span};
use crate::{
    domain::{
        Execution, Step,
        rules::{
            ExplainInput, cap, explain_execution, function_error_of, function_of_state, last_part,
            millis, role_name_of, steps_of,
        },
    },
    error::states,
};

/// JavaScript's `trimEnd()`.
fn trim_end(s: &str) -> &str {
    s.trim_end_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
}

impl StepFunctionsUseCases {
    /// The log lines of the function whose error failed the last task, around its last attempt.
    async fn failed_function_log(&self, definition: Option<&str>, steps: &[Step]) -> Vec<String> {
        let step = steps.iter().rev().find(|s| {
            s.attempts
                .iter()
                .any(|a| !a.ok && function_error_of(a.cause.as_deref()).is_some())
        });
        let Some(step) = step else {
            return vec![];
        };
        let function = function_of_state(definition, &step.name).filter(|f| !f.is_empty());
        let attempt = step.attempts.iter().rev().find(|a| !a.ok);
        let (Some(function), Some(started)) = (
            function,
            attempt.and_then(|a| a.started.as_deref().filter(|s| !s.is_empty())),
        ) else {
            return vec![];
        };
        let ended = attempt.and_then(|a| a.ended.as_deref()).unwrap_or(started);
        let (Some(start), Some(end)) = (millis(started), millis(ended)) else {
            return vec![];
        };
        let group = format!("/aws/lambda/{function}");
        let Ok(messages) = self
            .logs
            .messages(&group, start - 2_000, Some(end + 5_000), 100)
            .await
        else {
            return vec![];
        };
        let lines: Vec<String> = messages
            .iter()
            .map(|m| trim_end(m).to_owned())
            .filter(|m| !m.is_empty())
            .collect();
        lines[lines.len().saturating_sub(20)..].to_vec()
    }

    /// An execution: its steps from the history, why it ended as it did, and the failed
    /// function's log.
    #[tracing::instrument(skip(self))]
    pub async fn get_execution(&self, arn: &str) -> R<Execution> {
        let (e, events, machine) = tokio::join!(
            self.store.execution(arn),
            self.history(arn),
            self.store.machine_for_execution(arn),
        );
        let e = e.map_err(states)?;
        let events = events?;
        let (definition, role_arn) = machine.unwrap_or((None, None));
        let status = e.status.clone().unwrap_or_else(|| "RUNNING".into());
        let (steps, waiting) = steps_of(&events, &status);
        let ms = span(e.start.as_deref(), e.stop.as_deref());
        let role_name = role_name_of(role_arn.as_deref().unwrap_or_default());
        let redrive_count = e.redrive_count.unwrap_or(0);
        let (verdict, checks) = explain_execution(&ExplainInput {
            status: &status,
            error: e.error.as_deref(),
            cause: e.cause.as_deref(),
            definition: definition.as_deref(),
            role_name: &role_name,
            steps: &steps,
            waiting: waiting.as_ref(),
            ms,
            redrive_count,
        });
        let log = if status == "FAILED" {
            self.failed_function_log(definition.as_deref(), &steps)
                .await
        } else {
            vec![]
        };
        let machine_arn = e.machine_arn.clone().unwrap_or_default();
        Ok(Execution {
            arn: e.arn.unwrap_or_else(|| arn.to_owned()),
            name: e.name.unwrap_or_default(),
            machine_name: last_part(&machine_arn, ':'),
            machine_arn,
            status,
            start: e.start,
            stop: e.stop,
            ms,
            input: cap(e.input, MAX_TEXT),
            output: cap(e.output, MAX_TEXT),
            error: e.error,
            cause: cap(e.cause, MAX_TEXT),
            redrive_count,
            redrivable: e.redrive_status.as_deref() == Some("REDRIVABLE"),
            steps: steps
                .into_iter()
                .map(|s| Step {
                    input: cap(s.input, MAX_TEXT),
                    output: cap(s.output, MAX_TEXT),
                    ..s
                })
                .collect(),
            events: events.len(),
            waiting,
            verdict,
            checks,
            log,
        })
    }
}
