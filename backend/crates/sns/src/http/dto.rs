//! The checks of `web/src/features/sns/schemas/sns-schemas.ts`, with the same messages.

use std::{collections::HashSet, sync::LazyLock};

use regex::Regex;
use serde_json::Value;
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim, length},
};

use crate::domain::{AttributeType, Message, MessageAttribute, SubscriptionUpdate};

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid regex")
}

static TOPIC_ARN: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"^arn:aws[A-Za-z0-9_-]*:sns:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_-]{1,256}(\.fifo)?$")
});
static SUBSCRIPTION_ARN: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"^arn:aws[A-Za-z0-9_-]*:sns:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_.-]+:[A-Za-z0-9_-]+$")
});
static QUEUE_ARN: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"^arn:aws[A-Za-z0-9_-]*:sqs:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_.-]{1,80}$")
});
static ATTRIBUTE_NAME: LazyLock<Regex> = LazyLock::new(|| regex(r"^[A-Za-z0-9_.-]{1,256}$"));
static RESERVED: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)^(aws\.|amazon\.)"));
static NUMBER: LazyLock<Regex> =
    LazyLock::new(|| regex(r"^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$"));
/// A FIFO message group or deduplication ID.
static FIFO_ID: LazyLock<Regex> =
    LazyLock::new(|| regex(r##"^[A-Za-z0-9_!"#$%&'()*+,./:;<=>?@\[\\\]^`{|}~-]{1,128}$"##));

/// 256 KB in all, as SNS counts it: the message, the subject and the attributes.
const MAX_BYTES: usize = 256 * 1024;
const MAX_ATTRIBUTES: usize = 10;

fn arn_of(query: &Value, pattern: &Regex, message: &str) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let arn = issues.string(m, "arn");
    if let Some(a) = &arn {
        issues.check(pattern.is_match(a), "arn", message);
    }
    issues.finish()?;
    Ok(arn.unwrap_or_default())
}

pub fn topic_query(query: &Value) -> Result<String, AppError> {
    arn_of(query, &TOPIC_ARN, "Not a topic ARN")
}

pub fn subscription_query(query: &Value) -> Result<String, AppError> {
    arn_of(query, &SUBSCRIPTION_ARN, "Not a subscription ARN")
}

/// One attribute's checks, as an object of its own: its refinement runs when it has no type error.
fn attribute(value: &Value) -> (Issues, Option<MessageAttribute>) {
    let mut issues = Issues::default();
    let Some(m) = value.as_object() else {
        issues.fatal("item", zod::expected("object", Some(value)));
        return (issues, None);
    };
    let name = issues.string(m, "name");
    if let Some(n) = &name {
        let ok = ATTRIBUTE_NAME.is_match(n);
        issues.check(ok, "name", "Letters, digits, _ - . only, at most 256");
        let reserved = "Names that start with AWS. or Amazon. are reserved";
        issues.check(!RESERVED.is_match(n), "name", reserved);
        let dots = !n.starts_with('.') && !n.ends_with('.') && !n.contains("..");
        let message = "No dot at the start or end, and no two in a row";
        issues.check(dots, "name", message);
    }
    let kind = issues.one_of(m, "type", &["String", "Number"]);
    let text = issues.string(m, "value");
    if let Some(v) = &text {
        issues.check(!v.is_empty(), "value", "Enter a value");
    }
    if !issues.aborted() {
        let number = kind.as_deref() != Some("Number")
            || text.as_deref().is_some_and(|v| NUMBER.is_match(js_trim(v)));
        issues.check(number, "value", "Enter a number");
    }
    let found = match (name, kind, text) {
        (Some(name), Some(kind), Some(value)) => {
            let kind = if kind == "Number" {
                AttributeType::Number
            } else {
                AttributeType::String
            };
            let value = match kind {
                AttributeType::Number => js_trim(&value).to_owned(),
                AttributeType::String => value,
            };
            Some(MessageAttribute { name, kind, value })
        }
        _ => None,
    };
    (issues, found)
}

fn fifo_id(issues: &mut Issues, m: &serde_json::Map<String, Value>, field: &str) -> Option<String> {
    let id = issues.empty_or(m, field, |s| {
        if FIFO_ID.is_match(s) {
            vec![]
        } else {
            vec!["1 to 128 letters, digits or punctuation"]
        }
    });
    id.filter(|s| !s.is_empty())
}

pub fn publish(body: Option<&Value>) -> Result<Message, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let topic_arn = issues.string(m, "topicArn");
    if let Some(t) = &topic_arn {
        issues.check(TOPIC_ARN.is_match(t), "topicArn", "Not a topic ARN");
    }
    let message = issues.string(m, "message");
    if let Some(t) = &message {
        issues.check(!t.is_empty(), "message", "Enter a message");
    }
    let subject = issues.opt_string(m, "subject");
    if let Some(s) = &subject {
        issues.check(length(s) <= 100, "subject", "At most 100 characters");
        let one_line = !s.contains(['\r', '\n']);
        issues.check(one_line, "subject", "One line only");
    }
    let mut attributes = Vec::new();
    // Names, types and values as sent, for the checks of the whole message.
    let mut raw: Vec<(Option<String>, String, String)> = Vec::new();
    match m.get("attributes") {
        None => {}
        Some(Value::Array(all)) if all.len() > MAX_ATTRIBUTES => {
            // Zod checks the length first, and then not the attributes themselves.
            issues.add("attributes", "At most 10 attributes");
            let text = |a: &Value, k: &str| a.get(k).and_then(Value::as_str).map(str::to_owned);
            raw = all
                .iter()
                .map(|a| {
                    let (t, v) = (text(a, "type"), text(a, "value"));
                    (
                        text(a, "name"),
                        t.unwrap_or_default(),
                        v.unwrap_or_default(),
                    )
                })
                .collect();
        }
        Some(Value::Array(all)) => {
            for item in all {
                let (found, attribute) = attribute(item);
                issues.nest("attributes", found);
                if let Some(a) = attribute {
                    let kind = a.kind.as_str().to_owned();
                    raw.push((Some(a.name.clone()), kind, a.value.clone()));
                    attributes.push(a);
                }
            }
        }
        other => issues.fatal("attributes", zod::expected("array", other)),
    }
    let group_id = fifo_id(&mut issues, m, "groupId");
    let deduplication_id = fifo_id(&mut issues, m, "deduplicationId");
    if !issues.aborted() {
        let names: HashSet<Option<&String>> = raw.iter().map(|a| a.0.as_ref()).collect();
        let unique = names.len() == raw.len();
        issues.check(unique, "attributes", "Each attribute needs its own name");
        let sizes = raw
            .iter()
            .map(|(n, t, v)| n.as_deref().unwrap_or_default().len() + t.len() + v.len());
        let total = message.as_deref().unwrap_or_default().len()
            + subject.as_deref().unwrap_or_default().len()
            + sizes.sum::<usize>();
        let message = "A message, with its subject and attributes, can be at most 256 KB";
        issues.check(total <= MAX_BYTES, "message", message);
    }
    issues.finish()?;
    Ok(Message {
        topic_arn: topic_arn.unwrap_or_default(),
        message: message.unwrap_or_default(),
        subject: subject.filter(|s| !s.is_empty()),
        attributes,
        group_id,
        deduplication_id,
    })
}

fn is_json_object(text: &str) -> bool {
    serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_object())
}

/// Only what is sent changes. An empty filter policy removes it; a dead-letter queue can't be
/// removed (the emulator refuses).
pub fn subscription_update(body: Option<&Value>) -> Result<SubscriptionUpdate, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let arn = issues.string(m, "arn");
    if let Some(a) = &arn {
        let ok = SUBSCRIPTION_ARN.is_match(a);
        issues.check(ok, "arn", "Not a subscription ARN");
    }
    let raw = issues.opt_boolean(m, "raw");
    let filter_policy = issues.opt_string(m, "filterPolicy");
    if let Some(p) = &filter_policy {
        let ok = p.is_empty() || is_json_object(p);
        let message = "Enter a JSON object, or nothing to remove the filter";
        issues.check(ok, "filterPolicy", message);
    }
    let scopes = ["MessageAttributes", "MessageBody"];
    let filter_policy_scope = match m.get("filterPolicyScope") {
        None => None,
        Some(_) => issues.one_of(m, "filterPolicyScope", &scopes),
    };
    let dead_letter_queue_arn = issues.opt_string(m, "deadLetterQueueArn");
    if let Some(q) = &dead_letter_queue_arn {
        issues.check(
            QUEUE_ARN.is_match(q),
            "deadLetterQueueArn",
            "Not a queue ARN",
        );
    }
    if !issues.aborted() {
        let given = [
            "raw",
            "filterPolicy",
            "filterPolicyScope",
            "deadLetterQueueArn",
        ];
        if !given.iter().any(|k| m.contains_key(*k)) {
            issues.form("Nothing to change");
        }
    }
    issues.finish()?;
    Ok(SubscriptionUpdate {
        arn: arn.unwrap_or_default(),
        raw,
        filter_policy,
        filter_policy_scope,
        dead_letter_queue_arn,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const TOPIC: &str = "arn:aws:sns:us-east-1:000000000000:t";

    fn refusal(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    /// Answers checked against the Zod schema itself.
    #[test]
    fn refuses_as_zod() {
        let two = json!([{ "name": "a", "type": "String", "value": "1" }, { "name": "a", "type": "String", "value": "2" }]);
        let body =
            json!({ "topicArn": TOPIC, "message": "m", "groupId": "a b", "attributes": two });
        let (message, d) = refusal(publish(Some(&body)).unwrap_err());
        assert_eq!(message, "1 to 128 letters, digits or punctuation");
        assert_eq!(
            d,
            json!({ "fields": { "groupId": [message], "attributes": ["Each attribute needs its own name"] } })
        );
        let body = json!({ "topicArn": TOPIC, "message": "m", "groupId": 5, "attributes": two });
        assert_eq!(
            refusal(publish(Some(&body)).unwrap_err()).1,
            json!({ "fields": { "groupId": ["Invalid input"] } })
        );
        let bad = json!([{ "name": ".aws.x..", "type": "Number", "value": "x" }]);
        let body = json!({ "topicArn": TOPIC, "message": "m", "attributes": bad });
        assert_eq!(
            refusal(publish(Some(&body)).unwrap_err()).1,
            json!({ "fields": { "attributes": ["No dot at the start or end, and no two in a row", "Enter a number"] } })
        );
        let bad = json!([{ "name": "x", "type": "Bin", "value": "x" }, { "name": "x", "type": "String", "value": "" }]);
        let body = json!({ "topicArn": TOPIC, "message": "m", "attributes": bad });
        assert_eq!(
            refusal(publish(Some(&body)).unwrap_err()).1,
            json!({ "fields": { "attributes": ["Invalid option: expected one of \"String\"|\"Number\"", "Enter a value"] } })
        );
        let body = json!({ "topicArn": "x", "message": "", "subject": "a\n".repeat(60) });
        assert_eq!(
            refusal(publish(Some(&body)).unwrap_err()),
            (
                "Not a topic ARN".into(),
                json!({ "fields": { "topicArn": ["Not a topic ARN"], "message": ["Enter a message"], "subject": ["At most 100 characters", "One line only"] } })
            )
        );
        let sub = "arn:aws:sns:us-east-1:000000000000:t:abc-1";
        let (message, d) = refusal(subscription_update(Some(&json!({ "arn": sub }))).unwrap_err());
        assert_eq!(
            (message.as_str(), d),
            (
                "Nothing to change",
                json!({ "fields": {}, "form": ["Nothing to change"] })
            )
        );
        let d = refusal(subscription_update(Some(&json!({ "arn": "x" }))).unwrap_err()).1;
        assert_eq!(
            d,
            json!({ "fields": { "arn": ["Not a subscription ARN"] }, "form": ["Nothing to change"] })
        );
        let body = json!({ "arn": sub, "filterPolicy": "[]" });
        assert_eq!(
            refusal(subscription_update(Some(&body)).unwrap_err()).1,
            json!({ "fields": { "filterPolicy": ["Enter a JSON object, or nothing to remove the filter"] } })
        );
    }

    #[test]
    fn takes_a_message() {
        let attributes = json!([{ "name": "n", "type": "Number", "value": " 1.5e3 " }, { "name": "s", "type": "String", "value": " x " }]);
        let body = json!({ "topicArn": format!("{TOPIC}.fifo"), "message": "m", "subject": "", "attributes": attributes, "groupId": "g", "deduplicationId": "" });
        let m = publish(Some(&body)).unwrap();
        assert_eq!(
            (m.subject, m.group_id.as_deref(), m.deduplication_id),
            (None, Some("g"), None)
        );
        let values: Vec<&str> = m.attributes.iter().map(|a| a.value.as_str()).collect();
        assert_eq!(values, ["1.5e3", " x "]);
        let u = subscription_update(Some(
            &json!({ "arn": "arn:aws:sns:us-east-1:000000000000:t:a", "filterPolicy": "" }),
        ))
        .unwrap();
        assert_eq!(u.filter_policy.as_deref(), Some(""));
        assert!(FIFO_ID.is_match("a!\"#$%&'()*+,./:;<=>?@[\\]^`{|}~-_"));
        assert!(!FIFO_ID.is_match("a b"));
    }
}
