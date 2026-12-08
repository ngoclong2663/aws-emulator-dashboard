//! The checks of `web/src/features/stepfunctions/schemas/stepfunctions-schemas.ts`, with the
//! same messages, in the same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, opt_text, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{MachineInput, StartInput, StopInput, TestStateInput, TokenInput, json::parse};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static MACHINE_ARN: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^arn:aws:states:[a-z0-9-]+:[0-9]{12}:stateMachine:[A-Za-z0-9_-]{1,80}(:[A-Za-z0-9_-]{1,80})?$",
    )
});
static EXECUTION_ARN: LazyLock<Regex> = LazyLock::new(|| {
    re(r"^arn:aws:states:[a-z0-9-]+:[0-9]{12}:execution:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,80}$")
});
static ROLE_ARN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9_+=,.@/-]{1,512}$"));
static NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]{1,80}$"));
static LOG_GROUP: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_#/.-]{1,512}$"));

const MACHINE_TYPES: &[&str] = &["STANDARD", "EXPRESS"];
const LOG_LEVELS: &[&str] = &["OFF", "ALL", "ERROR", "FATAL"];
const MAX_PAYLOAD: usize = 262_144;
const NAME_RULE: &str = "Letters, digits, - and _, at most 80";

fn machine_arn(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "arn",
        true,
        &[Rule::Matches(&MACHINE_ARN, "A state machine ARN")],
    )
    .unwrap_or_default()
}

fn execution_arn(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "arn",
        true,
        &[Rule::Matches(&EXECUTION_ARN, "An execution ARN")],
    )
    .unwrap_or_default()
}

fn role_arn(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "roleArn",
        true,
        &[Rule::Matches(&ROLE_ARN, "Pick a role")],
    )
    .unwrap_or_default()
}

/// `jsonText(what).default("{}")`: text that must parse as JSON, at most 262,144 characters.
fn json_text(issues: &mut Issues, m: &Map<String, Value>, field: &str, what: &str) -> String {
    let Some(value) = m.get(field) else {
        return "{}".into();
    };
    let found = text_of(
        issues,
        field,
        Some(value),
        false,
        &[Rule::Max(MAX_PAYLOAD, "At most 262,144 characters")],
    );
    if let Some(s) = &found
        && parse(s).is_err()
    {
        issues.add(field, format!("The {what} must be JSON"));
    }
    found.unwrap_or_default()
}

/// `z.string().trim().max(max, message).default("")`.
fn trimmed_or_empty(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    max: usize,
    message: &str,
) -> String {
    if m.get(field).is_none() {
        return String::new();
    }
    text(issues, m, field, true, &[Rule::Max(max, message)]).unwrap_or_default()
}

fn task_token(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "token",
        true,
        &[
            Rule::Min(1, "No token"),
            Rule::Max(1_024, "At most 1,024 characters"),
        ],
    )
    .unwrap_or_default()
}

pub fn machine_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let arn = machine_arn(&mut issues, m);
    issues.finish()?;
    Ok(arn)
}

pub fn execution_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let arn = execution_arn(&mut issues, m);
    issues.finish()?;
    Ok(arn)
}

pub fn start(input: Option<&Value>) -> Result<StartInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let arn = machine_arn(&mut issues, m);
    let json = json_text(&mut issues, m, "input", "input");
    let name = opt_text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(&NAME, NAME_RULE)],
    );
    issues.finish()?;
    Ok(StartInput {
        arn,
        input: json,
        name,
    })
}

pub fn stop(input: Option<&Value>) -> Result<StopInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let arn = execution_arn(&mut issues, m);
    let error = trimmed_or_empty(&mut issues, m, "error", 256, "At most 256 characters");
    let cause = trimmed_or_empty(&mut issues, m, "cause", 32_768, "At most 32,768 characters");
    issues.finish()?;
    Ok(StopInput { arn, error, cause })
}

pub fn redrive(input: Option<&Value>) -> Result<String, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let arn = execution_arn(&mut issues, m);
    issues.finish()?;
    Ok(arn)
}

pub fn token(input: Option<&Value>) -> Result<TokenInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let found = match m.get("outcome").and_then(Value::as_str) {
        Some("success") => {
            let token = task_token(&mut issues, m);
            let output = json_text(&mut issues, m, "output", "output");
            TokenInput::Success { token, output }
        }
        Some("failure") => {
            let token = task_token(&mut issues, m);
            let error = trimmed_or_empty(&mut issues, m, "error", 256, "At most 256 characters");
            let cause =
                trimmed_or_empty(&mut issues, m, "cause", 32_768, "At most 32,768 characters");
            TokenInput::Failure {
                token,
                error,
                cause,
            }
        }
        _ => {
            issues.fatal(
                "outcome",
                "Invalid discriminator value. Expected 'success' | 'failure'",
            );
            return Err(issues.finish().unwrap_err());
        }
    };
    issues.finish()?;
    Ok(found)
}

pub fn test_state(input: Option<&Value>) -> Result<TestStateInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let state = text(
        &mut issues,
        m,
        "state",
        false,
        &[
            Rule::Min(1, "Enter a state"),
            Rule::Max(MAX_PAYLOAD, "At most 262,144 characters"),
        ],
    );
    if let Some(s) = &state {
        match parse(s) {
            Err(e) => issues.add("state", format!("The state isn't JSON: {e}")),
            Ok(d) => {
                let typed = d
                    .as_object()
                    .is_some_and(|o| o.get("Type").is_some_and(Value::is_string));
                if !typed {
                    issues.add("state", "The state needs a Type");
                }
            }
        }
    }
    let json = json_text(&mut issues, m, "input", "input");
    let role = role_arn(&mut issues, m);
    issues.finish()?;
    Ok(TestStateInput {
        state: state.unwrap_or_default(),
        input: json,
        role_arn: role,
    })
}

/// `definitionText`: a JSON object with StartAt and States.
fn definition(issues: &mut Issues, m: &Map<String, Value>) -> String {
    let found = text(
        issues,
        m,
        "definition",
        false,
        &[
            Rule::Min(1, "Enter the definition"),
            Rule::Max(1_048_576, "At most 1 MB"),
        ],
    );
    if let Some(s) = &found {
        match parse(s) {
            Err(e) => issues.add("definition", format!("The definition isn't JSON: {e}")),
            Ok(Value::Object(d)) => {
                let start = d.get("StartAt").is_some_and(Value::is_string);
                // typeof null and typeof [] are "object" too.
                let states = matches!(
                    d.get("States"),
                    Some(Value::Object(_) | Value::Array(_) | Value::Null)
                );
                if !start || !states {
                    issues.add("definition", "The definition needs StartAt and States");
                }
            }
            Ok(_) => issues.add("definition", "The definition must be a JSON object"),
        }
    }
    found.unwrap_or_default()
}

pub fn machine(input: Option<&Value>) -> Result<MachineInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let arn = opt_text(
        &mut issues,
        m,
        "arn",
        true,
        &[Rule::Matches(&MACHINE_ARN, "A state machine ARN")],
    );
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(&NAME, NAME_RULE)],
    );
    let kind = issues.one_of(m, "type", MACHINE_TYPES);
    let definition = definition(&mut issues, m);
    let role = role_arn(&mut issues, m);
    let log_level = issues.one_of(m, "logLevel", LOG_LEVELS);
    let include = issues.boolean(m, "includeExecutionData");
    let log_group = match m.get("logGroup") {
        Some(Value::Null) => None,
        other => text_of(
            &mut issues,
            "logGroup",
            other,
            true,
            &[Rule::Matches(&LOG_GROUP, "Pick a log group")],
        ),
    };
    if !issues.aborted()
        && log_level.as_deref() != Some("OFF")
        && log_group.as_deref().unwrap_or_default().is_empty()
    {
        issues.add("logGroup", "Pick a log group for the logs");
    }
    issues.finish()?;
    Ok(MachineInput {
        arn,
        name: name.unwrap_or_default(),
        kind: kind.unwrap_or_default(),
        definition,
        role_arn: role,
        log_level: log_level.unwrap_or_default(),
        include_execution_data: include.unwrap_or_default(),
        log_group,
    })
}
