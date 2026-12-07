//! Pure rules, unit tested.

use serde_json::Value;
use shared::zod::js_trim;

use super::{Access, Attributes, KeyAccess, KeyMetadata, Topic};

/// SNS's service principal: what a queue's or a key's policy must let in.
pub const SNS: &str = "sns.amazonaws.com";
/// What SNS needs from a queue's key: to make a data key, and to use it.
pub const GENERATE_DATA_KEY: &[&str] =
    &["kms:generatedatakey", "kms:generatedatakey*", "kms:*", "*"];
pub const DECRYPT: &[&str] = &["kms:decrypt", "kms:*", "*"];

/// The last part of an ARN: a topic's name.
pub fn name_of(arn: &str) -> String {
    arn.rsplit(':').next().unwrap_or(arn).to_owned()
}

fn text<'a>(a: Option<&'a Attributes>, key: &str) -> Option<&'a str> {
    a.and_then(|a| a.get(key)).map(String::as_str)
}

pub fn topic_of(arn: &str, a: Option<&Attributes>) -> Topic {
    let count = |key| text(a, key).map_or(0, |v| v.trim().parse().unwrap_or(0));
    Topic {
        arn: arn.to_owned(),
        name: name_of(arn),
        fifo: text(a, "FifoTopic") == Some("true"),
        display_name: text(a, "DisplayName").unwrap_or_default().to_owned(),
        kms_key_id: text(a, "KmsMasterKeyId")
            .filter(|k| !k.is_empty())
            .map(str::to_owned),
        confirmed: count("SubscriptionsConfirmed"),
        pending: count("SubscriptionsPending"),
    }
}

/// A queue of the topic's own account and Region: its account and name. None for anything else.
pub fn own_queue<'a>(queue_arn: &'a str, topic_arn: &str) -> Option<(&'a str, &'a str)> {
    let q: Vec<&str> = queue_arn.split(':').collect();
    let t: Vec<&str> = topic_arn.split(':').collect();
    let (account, name) = (*q.get(4)?, *q.get(5)?);
    let own = q.get(2) == Some(&"sqs")
        && !name.is_empty()
        && q.get(3) == t.get(3)
        && Some(&account) == t.get(4);
    own.then_some((account, name))
}

/// A function without a version or alias, of the topic's own account and Region: its account
/// and name.
pub fn own_function<'a>(arn: &'a str, topic_arn: &str) -> Option<(&'a str, &'a str)> {
    let p: Vec<&str> = arn.split(':').collect();
    let t: Vec<&str> = topic_arn.split(':').collect();
    if p.len() != 7 {
        return None;
    }
    let (service, region, account, kind, name) = (p[2], p[3], p[4], p[5], p[6]);
    let own = service == "lambda"
        && kind == "function"
        && !name.is_empty()
        && region == t.get(3).copied().unwrap_or_default()
        && account == t.get(4).copied().unwrap_or_default();
    own.then_some((account, name))
}

/// The dead-letter queue of a subscription's `RedrivePolicy`.
pub fn dead_letter_of(redrive: Option<&str>) -> Option<String> {
    let redrive = redrive.filter(|r| !r.is_empty())?;
    let value: Value = serde_json::from_str(redrive).ok()?;
    let arn = value.get("deadLetterTargetArn")?.as_str()?;
    (!arn.is_empty()).then(|| arn.to_owned())
}

/// What a key's state says by itself; None: its policy decides.
pub fn key_state_access(meta: &KeyMetadata) -> Option<KeyAccess> {
    match meta.state.as_deref() {
        Some("Disabled") => Some(KeyAccess::Disabled),
        Some("PendingDeletion" | "PendingReplicaDeletion") => Some(KeyAccess::PendingDeletion),
        Some("Enabled") if meta.manager.as_deref() == Some("AWS") => Some(KeyAccess::AwsManaged),
        Some("Enabled") => None,
        _ => Some(KeyAccess::Unknown),
    }
}

/// SNS needs both: to make a data key and to decrypt with it.
pub fn key_access(generate: Access, decrypt: Access) -> KeyAccess {
    let both = [generate, decrypt];
    if both.contains(&Access::Refused) {
        KeyAccess::Refused
    } else if both.contains(&Access::Unknown) {
        KeyAccess::Unknown
    } else {
        KeyAccess::Allowed
    }
}

/// SNS's reason for refusing a message, without its prefix: the first line (a filter policy error
/// goes on with the parser's position).
pub fn refusal(message: &str) -> String {
    let message = message
        .strip_prefix("Invalid parameter: ")
        .unwrap_or(message);
    let first = js_trim(message.split('\n').next().unwrap_or_default());
    if first.is_empty() {
        "SNS refused the request".to_owned()
    } else {
        first.to_owned()
    }
}

/// The sum of a metric's values, or None when there are none.
pub fn sum(values: &[f64]) -> Option<i64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOPIC: &str = "arn:aws:sns:us-east-1:000000000000:t";

    #[test]
    fn reads_a_topic() {
        let a: Attributes = [
            ("FifoTopic", "true"),
            ("DisplayName", "D"),
            ("KmsMasterKeyId", ""),
            ("SubscriptionsConfirmed", "2"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect();
        let t = topic_of("arn:aws:sns:us-east-1:000000000000:t.fifo", Some(&a));
        assert_eq!(
            (t.name.as_str(), t.fifo, t.display_name.as_str()),
            ("t.fifo", true, "D")
        );
        assert_eq!((t.kms_key_id, t.confirmed, t.pending), (None, 2, 0));
        let bare = topic_of(TOPIC, None);
        assert_eq!((bare.fifo, bare.display_name.as_str()), (false, ""));
    }

    #[test]
    fn checks_only_own_queues_and_functions() {
        let q = "arn:aws:sqs:us-east-1:000000000000:q";
        assert_eq!(own_queue(q, TOPIC), Some(("000000000000", "q")));
        for other in [
            "arn:aws:sqs:eu-west-1:000000000000:q",
            "arn:aws:sqs:us-east-1:111122223333:q",
            "arn:aws:sqs:us-east-1:000000000000:",
            "arn:aws:lambda:us-east-1:000000000000:function:f",
            "someone@example.com",
        ] {
            assert_eq!(own_queue(other, TOPIC), None, "{other}");
        }
        let f = "arn:aws:lambda:us-east-1:000000000000:function:f";
        assert_eq!(own_function(f, TOPIC), Some(("000000000000", "f")));
        for other in [
            "arn:aws:lambda:us-east-1:000000000000:function:f:1",
            "arn:aws:lambda:eu-west-1:000000000000:function:f",
            "arn:aws:lambda:us-east-1:000000000000:layer:f",
            "arn:aws:lambda:us-east-1:000000000000:function:",
        ] {
            assert_eq!(own_function(other, TOPIC), None, "{other}");
        }
    }

    #[test]
    fn reads_the_dead_letter_queue() {
        let q = "arn:aws:sqs:us-east-1:000000000000:d";
        let redrive = format!("{{\"deadLetterTargetArn\":\"{q}\"}}");
        assert_eq!(dead_letter_of(Some(&redrive)), Some(q.to_owned()));
        for odd in [
            "",
            "{",
            "{\"deadLetterTargetArn\":\"\"}",
            "{\"deadLetterTargetArn\":1}",
            "null",
        ] {
            assert_eq!(dead_letter_of(Some(odd)), None, "{odd}");
        }
        assert_eq!(dead_letter_of(None), None);
    }

    #[test]
    fn combines_the_key_checks() {
        let meta = |state: &str, manager: &str| KeyMetadata {
            key_id: "k".into(),
            arn: None,
            state: Some(state.into()),
            manager: Some(manager.into()),
        };
        assert_eq!(
            key_state_access(&meta("Disabled", "CUSTOMER")),
            Some(KeyAccess::Disabled)
        );
        assert_eq!(
            key_state_access(&meta("PendingDeletion", "CUSTOMER")),
            Some(KeyAccess::PendingDeletion)
        );
        assert_eq!(
            key_state_access(&meta("PendingImport", "CUSTOMER")),
            Some(KeyAccess::Unknown)
        );
        assert_eq!(
            key_state_access(&meta("Enabled", "AWS")),
            Some(KeyAccess::AwsManaged)
        );
        assert_eq!(
            key_state_access(&meta("Disabled", "AWS")),
            Some(KeyAccess::Disabled)
        );
        assert_eq!(key_state_access(&meta("Enabled", "CUSTOMER")), None);
        use Access::*;
        assert_eq!(key_access(Allowed, Allowed), KeyAccess::Allowed);
        assert_eq!(key_access(Allowed, Refused), KeyAccess::Refused);
        assert_eq!(key_access(Unknown, Refused), KeyAccess::Refused);
        assert_eq!(key_access(Unknown, Allowed), KeyAccess::Unknown);
        assert_eq!(key_access(Allowed, Unknown), KeyAccess::Unknown);
    }

    #[test]
    fn words_a_refusal() {
        assert_eq!(
            refusal("Invalid parameter: The MessageGroupId parameter is required for FIFO topics"),
            "The MessageGroupId parameter is required for FIFO topics"
        );
        assert_eq!(
            refusal("Invalid parameter: FilterPolicy: bad\n at [Source: x]"),
            "FilterPolicy: bad"
        );
        assert_eq!(refusal(""), "SNS refused the request");
        assert_eq!(sum(&[]), None);
        assert_eq!(sum(&[1.0, 2.0]), Some(3));
    }
}
