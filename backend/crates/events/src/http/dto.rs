use serde::Deserialize;
use validator::{Validate, ValidationError};

use crate::domain::{Event, rules};

fn check(ok: bool, message: &'static str) -> Result<(), ValidationError> {
    if ok {
        Ok(())
    } else {
        Err(ValidationError::new("invalid").with_message(message.into()))
    }
}

fn is_bus(name: &str) -> Result<(), ValidationError> {
    check(rules::is_bus(name), "Not an event bus name")
}

fn is_rule(name: &str) -> Result<(), ValidationError> {
    check(rules::is_rule(name), "Not a rule name")
}

fn is_schedule(name: &str) -> Result<(), ValidationError> {
    check(rules::is_rule(name), "Not a schedule name")
}

fn is_group(name: &str) -> Result<(), ValidationError> {
    check(rules::is_rule(name), "Not a schedule group name")
}

fn is_source(text: &str) -> Result<(), ValidationError> {
    check(!text.is_empty(), "Enter a source")?;
    check(text.chars().count() <= 256, "At most 256 characters")?;
    check(
        !text.starts_with("aws."),
        "Only AWS services may send events whose source starts with aws.",
    )
}

fn is_detail_type(text: &str) -> Result<(), ValidationError> {
    check(!text.is_empty(), "Enter a detail type")?;
    check(text.chars().count() <= 128, "At most 128 characters")
}

fn is_detail(text: &str) -> Result<(), ValidationError> {
    check(
        rules::is_json_object(text),
        "Enter a JSON object, such as {}",
    )
}

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct RulesQuery {
    #[validate(custom(function = is_bus))]
    pub bus: Option<String>,
}

#[derive(Deserialize, Validate)]
pub struct RuleQuery {
    #[serde(default)]
    #[validate(custom(function = is_bus))]
    pub bus: String,
    #[serde(default)]
    #[validate(custom(function = is_rule))]
    pub name: String,
}

#[derive(Deserialize, Validate)]
pub struct RuleInputQuery {
    #[serde(default)]
    #[validate(custom(function = is_bus))]
    pub bus: String,
    #[serde(default)]
    #[validate(custom(function = is_rule))]
    pub name: String,
    #[serde(default)]
    #[validate(length(min = 1, max = 64, message = "Not a target ID"))]
    pub target: String,
}

#[derive(Deserialize, Validate)]
pub struct SchedulesQuery {
    #[validate(custom(function = is_group))]
    pub group: Option<String>,
}

#[derive(Deserialize, Validate)]
pub struct ScheduleQuery {
    #[serde(default)]
    #[validate(custom(function = is_group))]
    pub group: String,
    #[serde(default)]
    #[validate(custom(function = is_schedule))]
    pub name: String,
}

/// What AWS refuses, or accepts and loses, is refused here with the field at fault.
#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct EventRequest {
    #[serde(default)]
    #[validate(custom(function = is_bus))]
    pub bus: String,
    #[serde(default)]
    #[validate(custom(function = is_source))]
    pub source: String,
    #[serde(default)]
    #[validate(custom(function = is_detail_type))]
    pub detail_type: String,
    #[serde(default)]
    #[validate(custom(function = is_detail))]
    pub detail: String,
}

impl From<EventRequest> for Event {
    fn from(r: EventRequest) -> Self {
        Self {
            bus: r.bus,
            source: r.source,
            detail_type: r.detail_type,
            detail: r.detail,
        }
    }
}
