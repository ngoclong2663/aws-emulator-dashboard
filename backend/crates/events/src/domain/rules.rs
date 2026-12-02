//! Pure rules, unit tested.

use serde_json::Value;

use super::{Event, Input, InputKind, RawTarget};

fn is_name(name: &str, max: usize, extra: &str) -> bool {
    (1..=max).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

pub fn is_bus(name: &str) -> bool {
    is_name(name, 256, "/.-_")
}

/// Rules, schedules and their groups.
pub fn is_rule(name: &str) -> bool {
    is_name(name, 64, ".-_")
}

pub fn is_json_object(text: &str) -> bool {
    serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_object())
}

pub fn input_kind(t: &RawTarget) -> InputKind {
    if t.transformer.is_some() {
        InputKind::Transformer
    } else if t.input.is_some() {
        InputKind::Constant
    } else if t.input_path.is_some() {
        InputKind::Path
    } else {
        InputKind::Event
    }
}

/// A constant, or a transformer's paths and template.
pub fn input_text(t: &RawTarget) -> Input {
    let Some((paths, template)) = &t.transformer else {
        return Input {
            input: t.input.clone(),
        };
    };
    let mut paths: Vec<_> = paths.iter().collect();
    paths.sort();
    let mut lines: Vec<String> = paths.iter().map(|(k, p)| format!("{k}: {p}")).collect();
    lines.push(template.clone());
    Input {
        input: Some(lines.join("\n")),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetKind {
    Queue,
    Function,
}

/// A target whose policy the console reads.
#[derive(Debug, PartialEq, Eq)]
pub struct OwnTarget<'a> {
    pub kind: TargetKind,
    pub name: &'a str,
    pub account_id: &'a str,
}

/// A queue, or a function without a version or alias, in the account and Region of the rule.
pub fn own_target<'a>(arn: &'a str, rule_arn: &str) -> Option<OwnTarget<'a>> {
    let parts: Vec<&str> = arn.split(':').collect();
    let rule: Vec<&str> = rule_arn.split(':').collect();
    let (kind, region, account_id, name) = match parts[..] {
        [_, _, "sqs", region, account, name, ..] => (TargetKind::Queue, region, account, name),
        [_, _, "lambda", region, account, "function", name] => {
            (TargetKind::Function, region, account, name)
        }
        _ => return None,
    };
    let same = rule.get(3) == Some(&region) && rule.get(4) == Some(&account_id);
    (same && !name.is_empty()).then_some(OwnTarget {
        kind,
        name,
        account_id,
    })
}

/// The event as the pattern sees it. The detail goes in as it was written: parsing it would change
/// large numbers.
pub fn event_json(event: &Event, bus_arn: &str, now: &str) -> String {
    let arn: Vec<&str> = bus_arn.split(':').collect();
    let part = |i: usize| Value::from(arn.get(i).copied().unwrap_or_default());
    let time = Value::from(format!("{}Z", now.get(..19).unwrap_or(now)));
    format!(
        r#"{{"id":"00000000-0000-0000-0000-000000000000","account":{},"source":{},"time":{time},"region":{},"resources":[],"detail-type":{},"detail":{}}}"#,
        part(4),
        Value::from(event.source.as_str()),
        part(3),
        Value::from(event.detail_type.as_str()),
        event.detail,
    )
}

/// Deliveries that failed, or `None` when the emulator can't say. It holds 20,000 metrics: once
/// full, it counts nothing for a new rule, and no failure of a rule that only succeeded before
/// (measured). So "0" needs every attempt to have succeeded.
pub fn failures(failed: i64, attempts: i64, successes: i64) -> Option<i64> {
    if failed > 0 {
        return Some(failed);
    }
    (attempts > 0 && attempts == successes).then_some(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target() -> RawTarget {
        RawTarget {
            id: "1".into(),
            arn: String::new(),
            role_arn: None,
            input: None,
            input_path: None,
            transformer: None,
            dead_letter_arn: None,
            retry_attempts: None,
            max_age_seconds: None,
        }
    }

    #[test]
    fn checks_names() {
        assert!(is_bus("aws.partner/x.com/1") && is_rule("my.rule_1-a"));
        assert!(!is_bus("") && !is_bus("a b") && !is_bus(&"a".repeat(257)));
        assert!(!is_rule("a/b") && !is_rule("é") && !is_rule(&"a".repeat(65)));
    }

    #[test]
    fn only_objects_are_details() {
        for ok in ["{}", " {\"a\":[1]} "] {
            assert!(is_json_object(ok), "{ok}");
        }
        for bad in ["", "[]", "1", "null", "{", "{a:1}", "{} x"] {
            assert!(!is_json_object(bad), "{bad}");
        }
    }

    #[test]
    fn tells_inputs_apart() {
        assert_eq!(input_kind(&target()), InputKind::Event);
        let path = RawTarget {
            input_path: Some("$.detail".into()),
            ..target()
        };
        assert_eq!(input_kind(&path), InputKind::Path);
        assert_eq!(input_text(&path).input, None);
        let constant = RawTarget {
            input: Some("{}".into()),
            ..target()
        };
        assert_eq!(input_kind(&constant), InputKind::Constant);
        assert_eq!(input_text(&constant).input.as_deref(), Some("{}"));
        let paths = vec![("b".into(), "$.b".into()), ("a".into(), "$.a".into())];
        let made = RawTarget {
            transformer: Some((paths, "<a> <b>".into())),
            ..target()
        };
        assert_eq!(input_kind(&made), InputKind::Transformer);
        assert_eq!(
            input_text(&made).input.as_deref(),
            Some("a: $.a\nb: $.b\n<a> <b>")
        );
    }

    #[test]
    fn only_queues_and_functions_next_to_the_rule() {
        let rule = "arn:aws:events:us-east-1:000000000000:rule/b/r";
        let own = |kind, name| {
            Some(OwnTarget {
                kind,
                name,
                account_id: "000000000000",
            })
        };
        assert_eq!(
            own_target("arn:aws:sqs:us-east-1:000000000000:q", rule),
            own(TargetKind::Queue, "q")
        );
        assert_eq!(
            own_target("arn:aws:lambda:us-east-1:000000000000:function:f", rule),
            own(TargetKind::Function, "f")
        );
        for other in [
            "arn:aws:sqs:us-east-1:111122223333:q",
            "arn:aws:sqs:eu-west-1:000000000000:q",
            "arn:aws:sns:us-east-1:000000000000:q",
            "arn:aws:sqs:us-east-1:000000000000:",
            "arn:aws:lambda:us-east-1:000000000000:function:f:live",
            "arn:aws:lambda:us-east-1:111122223333:function:f",
            "arn:aws:lambda:us-east-1:000000000000:layer:f",
            "nope",
            "",
        ] {
            assert_eq!(own_target(other, rule), None, "{other}");
        }
    }

    #[test]
    fn keeps_the_detail_as_written() {
        let event = Event {
            bus: "default".into(),
            source: "a\"b".into(),
            detail_type: "t".into(),
            detail: "{\"n\": 12345678901234567890123}".into(),
        };
        let arn = "arn:aws:events:us-east-1:000000000000:event-bus/default";
        let text = event_json(&event, arn, "2026-12-01T10:00:00.123Z");
        assert!(text.contains(r#""detail":{"n": 12345678901234567890123}"#));
        assert!(text.contains(r#""source":"a\"b""#) && text.contains(r#""region":"us-east-1""#));
        assert!(text.contains(r#""time":"2026-12-01T10:00:00Z""#));
        assert!(is_json_object(&text));
    }

    #[test]
    fn zero_failures_needs_every_attempt_to_have_succeeded() {
        assert_eq!(failures(2, 3, 1), Some(2));
        assert_eq!(failures(0, 3, 3), Some(0));
        assert_eq!(failures(0, 3, 2), None, "a failure that wasn't counted");
        assert_eq!(failures(0, 0, 0), None, "nothing was recorded");
    }
}
