//! Pure SQS rules, unit tested.

use std::sync::LazyLock;

use regex::Regex;

use super::{Attributes, Redrive};

static NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]+(\.fifo)?$").expect("valid regex"));

pub fn validate_queue_name(name: &str, fifo: bool) -> Result<(), &'static str> {
    if name.is_empty() {
        return Err("Enter a queue name");
    }
    if name.len() > 80 {
        return Err("At most 80 characters");
    }
    if !NAME.is_match(name) {
        return Err("Use letters, digits, hyphens and underscores (FIFO names end in .fifo)");
    }
    if fifo != name.ends_with(".fifo") {
        return Err("A FIFO queue name ends in .fifo, and only FIFO names do");
    }
    Ok(())
}

pub fn name_from_url(url: &str) -> &str {
    url.rsplit('/').next().unwrap_or(url)
}

pub fn name_from_arn(arn: &str) -> &str {
    arn.rsplit(':').next().unwrap_or(arn)
}

/// The `RedrivePolicy` attribute: `{"deadLetterTargetArn": "...", "maxReceiveCount": 3}` (the count may be a string).
pub fn redrive(attributes: &Attributes) -> Option<Redrive> {
    let policy: serde_json::Value = serde_json::from_str(attributes.get("RedrivePolicy")?).ok()?;
    let dlq_arn = policy.get("deadLetterTargetArn")?.as_str()?.to_owned();
    let max_receive_count = match policy.get("maxReceiveCount") {
        Some(serde_json::Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(serde_json::Value::String(s)) => s.parse().unwrap_or(0),
        _ => 0,
    };
    Some(Redrive {
        dlq_arn,
        max_receive_count,
    })
}

pub fn number(attributes: &Attributes, key: &str) -> i64 {
    attributes
        .get(key)
        .and_then(|v| v.parse().ok())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_names() {
        assert!(validate_queue_name("orders", false).is_ok());
        assert!(validate_queue_name("events.fifo", true).is_ok());
        assert!(validate_queue_name("bad.fifo", false).is_err());
        assert!(validate_queue_name("bad name", false).is_err());
    }

    #[test]
    fn parses_redrive_policy_with_string_or_number_count() {
        let mut attributes = Attributes::new();
        attributes.insert("RedrivePolicy".into(), r#"{"deadLetterTargetArn":"arn:aws:sqs:us-east-1:000000000000:dlq","maxReceiveCount":"3"}"#.into());
        assert_eq!(
            redrive(&attributes),
            Some(Redrive {
                dlq_arn: "arn:aws:sqs:us-east-1:000000000000:dlq".into(),
                max_receive_count: 3
            })
        );
        attributes.insert(
            "RedrivePolicy".into(),
            r#"{"deadLetterTargetArn":"arn:x:dlq","maxReceiveCount":5}"#.into(),
        );
        assert_eq!(redrive(&attributes).map(|r| r.max_receive_count), Some(5));
    }

    #[test]
    fn names_from_url_and_arn() {
        assert_eq!(
            name_from_url("https://127.0.0.1:9297/000000000000/orders"),
            "orders"
        );
        assert_eq!(
            name_from_arn("arn:aws:sqs:us-east-1:000000000000:orders-dlq"),
            "orders-dlq"
        );
    }
}
