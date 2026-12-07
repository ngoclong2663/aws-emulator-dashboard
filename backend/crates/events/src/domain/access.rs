//! Whether a queue's, a function's or a key's policy lets a sender use it. Follows what the
//! emulator enforces (measured: EventBridge and SNS, for queues and for functions).

use serde_json::{Map, Value};

use super::Access;

pub struct Request<'a> {
    /// The queue or the function.
    pub resource_arn: &'a str,
    /// The sender (a rule, a topic), matched by `aws:SourceArn`.
    pub rule_arn: &'a str,
    pub account_id: &'a str,
    /// Lowercase, as [`SEND_TO_QUEUE`] or [`INVOKE_FUNCTION`].
    pub actions: &'a [&'a str],
    /// The sender's service principal; None is EventBridge's.
    pub service: Option<&'a str>,
}

/// EventBridge's service principal, the sender when none is given.
pub const EVENTS: &str = "events.amazonaws.com";

/// The actions that let a rule send to a queue.
pub const SEND_TO_QUEUE: &[&str] = &["sqs:sendmessage", "sqs:*", "*"];
/// The actions that let a rule call a function.
pub const INVOKE_FUNCTION: &[&str] = &["lambda:invokefunction", "lambda:*", "*"];

type Statement = Map<String, Value>;

/// One text or several. None: something else is among them.
fn list(value: Option<&Value>) -> Option<Vec<&str>> {
    match value? {
        Value::Array(all) => all.iter().map(Value::as_str).collect(),
        one => Some(vec![one.as_str()?]),
    }
}

/// "*" and "?", as in IAM.
fn like(pattern: &str, text: &str) -> bool {
    let (p, t): (Vec<char>, Vec<char>) = (pattern.chars().collect(), text.chars().collect());
    let (mut i, mut j, mut star) = (0, 0, None);
    while j < t.len() {
        if i < p.len() && p[i] == '*' {
            star = Some((i, j));
            i += 1;
        } else if i < p.len() && (p[i] == '?' || p[i] == t[j]) {
            i += 1;
            j += 1;
        } else if let Some((s, from)) = star {
            star = Some((s, from + 1));
            i = s + 1;
            j = from + 1;
        } else {
            return false;
        }
    }
    p[i..].iter().all(|c| *c == '*')
}

/// None: something that isn't evaluated here.
fn principal(statement: &Statement, r: &Request) -> Option<bool> {
    let service = r.service.unwrap_or(EVENTS);
    let of = |p: &Statement, key: &str| -> Option<Vec<String>> {
        match p.get(key) {
            None => Some(vec![]),
            value => Some(list(value)?.into_iter().map(str::to_owned).collect()),
        }
    };
    match statement.get("Principal")? {
        Value::String(s) if s == "*" => Some(true),
        Value::Object(p) => {
            let (services, accounts) = (of(p, "Service")?, of(p, "AWS")?);
            Some(services.iter().any(|s| s == service) || accounts.iter().any(|a| a == "*"))
        }
        _ => None,
    }
}

fn condition(statement: &Statement, r: &Request) -> Option<bool> {
    let Some(all) = statement.get("Condition") else {
        return Some(true);
    };
    for (operator, tests) in all.as_object()? {
        let wild = matches!(operator.as_str(), "ArnEquals" | "ArnLike" | "StringLike");
        let tests = tests.as_object()?;
        if !wild && operator != "StringEquals" {
            return None;
        }
        for (key, value) in tests {
            let actual = match key.to_lowercase().as_str() {
                "aws:sourcearn" => r.rule_arn,
                "aws:sourceaccount" => r.account_id,
                _ => return None,
            };
            let wanted = list(Some(value))?;
            let met = |w: &&str| if wild { like(w, actual) } else { *w == actual };
            if !wanted.iter().any(met) {
                return Some(false);
            }
        }
    }
    Some(true)
}

fn applies(statement: &Statement, r: &Request) -> Option<bool> {
    if ["NotPrincipal", "NotAction", "NotResource"]
        .iter()
        .any(|k| statement.contains_key(*k))
    {
        return None;
    }
    let actions = list(statement.get("Action"))?;
    let resources = match statement.get("Resource") {
        None => vec!["*"],
        value => list(value)?,
    };
    let sends = |a: &&str| r.actions.contains(&a.to_lowercase().as_str());
    if !actions.iter().any(sends) || !resources.iter().any(|x| like(x, r.resource_arn)) {
        return Some(false);
    }
    let who = principal(statement, r);
    if who == Some(false) {
        return Some(false);
    }
    let when = condition(statement, r);
    if when == Some(false) {
        return Some(false);
    }
    who.and(when)
}

pub fn access_of(policy: Option<&str>, r: &Request) -> Access {
    let Some(policy) = policy.filter(|p| !p.is_empty()) else {
        return Access::Refused;
    };
    let Ok(document) = serde_json::from_str::<Value>(policy) else {
        return Access::Unknown;
    };
    let statements = match document.get("Statement") {
        Some(Value::Array(all)) => all.iter().collect(),
        Some(one) => vec![one],
        None => return Access::Unknown,
    };
    let (mut unknown, mut allowed) = (false, false);
    for statement in statements {
        let Some(s) = statement.as_object() else {
            return Access::Unknown;
        };
        let effect = s.get("Effect").and_then(Value::as_str);
        match applies(s, r) {
            None => unknown = true,
            Some(true) if effect == Some("Deny") => return Access::Refused,
            Some(true) if effect == Some("Allow") => allowed = true,
            Some(_) => {}
        }
    }
    match (unknown, allowed) {
        (true, _) => Access::Unknown,
        (false, true) => Access::Allowed,
        (false, false) => Access::Refused,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const R: Request = Request {
        resource_arn: "arn:aws:sqs:us-east-1:000000000000:q",
        rule_arn: "arn:aws:events:us-east-1:000000000000:rule/r",
        account_id: "000000000000",
        actions: SEND_TO_QUEUE,
        service: None,
    };

    fn of(statement: Value) -> Access {
        access_of(Some(&json!({ "Statement": statement }).to_string()), &R)
    }

    /// An "Allow" for the service on the queue, with what is given on top.
    fn allow(extra: Value) -> Value {
        let mut s = json!({ "Effect": "Allow", "Principal": { "Service": "events.amazonaws.com" }, "Action": "sqs:SendMessage", "Resource": R.resource_arn });
        for (k, v) in extra.as_object().into_iter().flatten() {
            s[k] = v.clone();
        }
        s
    }

    /// What was measured in the emulator: whether the event arrived.
    #[test]
    fn agrees_with_the_emulator() {
        let arn = |op: &str, v: &str| json!({ "Condition": { op: { "aws:SourceArn": v } } });
        let arrives = [
            json!({}),
            json!({ "Principal": "*" }),
            json!({ "Principal": { "AWS": "*" } }),
            json!({ "Principal": { "Service": ["sns.amazonaws.com", "events.amazonaws.com"] }, "Action": ["sqs:ReceiveMessage", "sqs:SendMessage"] }),
            json!({ "Action": "sqs:*" }),
            json!({ "Action": "SQS:SendMessage" }),
            arn("ArnEquals", R.rule_arn),
            arn("ArnLike", "arn:aws:events:*:*:rule/*"),
            arn("StringLike", "arn:aws:events:*"),
            json!({ "Condition": { "StringEquals": { "aws:SourceAccount": "000000000000" } } }),
        ];
        for extra in arrives {
            assert_eq!(of(allow(extra.clone())), Access::Allowed, "{extra}");
        }
        let lost = [
            json!({ "Principal": { "AWS": "arn:aws:iam::000000000000:root" } }),
            json!({ "Principal": { "Service": "sns.amazonaws.com" } }),
            json!({ "Action": "sqs:ReceiveMessage" }),
            json!({ "Resource": "arn:aws:sqs:us-east-1:000000000000:else" }),
            arn(
                "ArnEquals",
                "arn:aws:events:us-east-1:000000000000:rule/r-other",
            ),
            json!({ "Condition": { "StringEquals": { "aws:SourceAccount": "111122223333" } } }),
        ];
        for extra in lost {
            assert_eq!(of(allow(extra.clone())), Access::Refused, "{extra}");
        }
        assert_eq!(access_of(None, &R), Access::Refused);
        assert_eq!(of(json!([])), Access::Refused);
        assert_eq!(of(json!([allow(json!({}))])), Access::Allowed);
        let mut bare = allow(json!({}));
        bare.as_object_mut().map(|s| s.remove("Resource"));
        assert_eq!(of(bare), Access::Allowed);
        let deny =
            json!({ "Effect": "Deny", "Principal": "*", "Action": "sqs:*", "Resource": "*" });
        assert_eq!(of(json!([allow(json!({})), deny])), Access::Refused);
    }

    /// A function's policy, as `add-permission` writes it, measured by whether the function ran.
    #[test]
    fn agrees_with_the_emulator_for_functions() {
        let function = "arn:aws:lambda:us-east-1:000000000000:function:f";
        let r = |rule: &'static str| Request {
            resource_arn: function,
            rule_arn: rule,
            account_id: "000000000000",
            actions: INVOKE_FUNCTION,
            service: None,
        };
        let statement = |action: &str, condition: Value| {
            let mut s = json!({ "Sid": "s", "Effect": "Allow", "Principal": { "Service": "events.amazonaws.com" }, "Action": action, "Resource": function });
            if !condition.is_null() {
                s["Condition"] = condition;
            }
            json!({ "Version": "2012-10-17", "Id": "default", "Statement": [s] }).to_string()
        };
        let only_ok = json!({ "ArnLike": { "AWS:SourceArn": "arn:aws:events:us-east-1:000000000000:rule/ok" } });
        let policy = statement("lambda:InvokeFunction", only_ok);
        let ok = r("arn:aws:events:us-east-1:000000000000:rule/ok");
        let other = r("arn:aws:events:us-east-1:000000000000:rule/wrongarn");
        assert_eq!(access_of(Some(&policy), &ok), Access::Allowed);
        assert_eq!(access_of(Some(&policy), &other), Access::Refused);
        assert_eq!(access_of(None, &ok), Access::Refused, "no permission");
        let any = statement("lambda:*", Value::Null);
        assert_eq!(access_of(Some(&any), &other), Access::Allowed);
        let queue_action = statement("sqs:SendMessage", Value::Null);
        assert_eq!(access_of(Some(&queue_action), &ok), Access::Refused);
    }

    /// Better no answer than a wrong one.
    #[test]
    fn says_when_it_does_not_know() {
        let odd = [
            json!({ "Condition": { "Bool": { "aws:SecureTransport": "true" } } }),
            json!({ "Condition": { "StringEquals": { "aws:PrincipalOrgID": "o-1" } } }),
            json!({ "Condition": { "ArnNotLike": { "aws:SourceArn": "x" } } }),
            json!({ "Condition": "x" }),
            json!({ "Principal": { "Service": 1 } }),
            json!({ "Principal": null }),
            json!({ "Action": 5 }),
            json!({ "NotAction": "sqs:ReceiveMessage" }),
            json!({ "NotPrincipal": { "AWS": "x" } }),
        ];
        for extra in odd {
            assert_eq!(of(allow(extra.clone())), Access::Unknown, "{extra}");
        }
        for text in [
            "",
            "{",
            "null",
            "[]",
            "{}",
            "{\"Statement\":[1]}",
            "{\"Statement\":\"x\"}",
        ] {
            let expected = if text.is_empty() {
                Access::Refused
            } else {
                Access::Unknown
            };
            assert_eq!(access_of(Some(text), &R), expected, "{text}");
        }
        // A statement that isn't understood may be a Deny.
        let org = json!({ "Condition": { "StringEquals": { "aws:PrincipalOrgID": "o-1" } }, "Effect": "Deny" });
        assert_eq!(of(json!([allow(json!({})), allow(org)])), Access::Unknown);
        // A statement about something else doesn't matter, however odd.
        let other =
            json!({ "Action": "sqs:ReceiveMessage", "Condition": { "Bool": { "x": "y" } } });
        assert_eq!(of(json!([allow(json!({})), allow(other)])), Access::Allowed);
    }

    /// SNS sends as sns.amazonaws.com: a statement for EventBridge doesn't let it in, and a key
    /// policy's statements are read the same way (measured: what reached the queue).
    #[test]
    fn checks_the_sender_service() {
        let topic = "arn:aws:sns:us-east-1:000000000000:t";
        let sns = Request {
            rule_arn: topic,
            service: Some("sns.amazonaws.com"),
            ..R
        };
        let policy = |principal: Value, condition: Value| {
            let mut s = json!({ "Effect": "Allow", "Principal": principal, "Action": "sqs:SendMessage", "Resource": R.resource_arn });
            if !condition.is_null() {
                s["Condition"] = condition;
            }
            json!({ "Statement": [s] }).to_string()
        };
        let for_sns = json!({ "Service": "sns.amazonaws.com" });
        let for_events = json!({ "Service": "events.amazonaws.com" });
        let this_topic = json!({ "ArnEquals": { "aws:SourceArn": topic } });
        let other_topic = json!({ "ArnEquals": { "aws:SourceArn": format!("{topic}-other") } });
        let allowed = [
            policy(for_sns.clone(), Value::Null),
            policy(json!("*"), Value::Null),
            policy(json!({ "AWS": "*" }), Value::Null),
            policy(for_sns.clone(), this_topic),
        ];
        for p in allowed {
            assert_eq!(access_of(Some(&p), &sns), Access::Allowed, "{p}");
        }
        for p in [
            policy(for_events.clone(), Value::Null),
            policy(for_sns.clone(), other_topic),
        ] {
            assert_eq!(access_of(Some(&p), &sns), Access::Refused, "{p}");
        }
        // EventBridge is unchanged.
        assert_eq!(
            access_of(Some(&policy(for_events, Value::Null)), &R),
            Access::Allowed
        );
        assert_eq!(
            access_of(Some(&policy(for_sns, Value::Null)), &R),
            Access::Refused
        );
        // A key policy: GenerateDataKey and Decrypt for SNS, on every key ("*").
        let key = "arn:aws:kms:us-east-1:000000000000:key/k";
        let key_policy = json!({ "Statement": [
            { "Effect": "Allow", "Principal": { "AWS": "arn:aws:iam::000000000000:root" }, "Action": "kms:*", "Resource": "*" },
            { "Effect": "Allow", "Principal": { "Service": "sns.amazonaws.com" }, "Action": ["kms:GenerateDataKey*", "kms:Decrypt"], "Resource": "*" },
        ] })
        .to_string();
        let use_key = |actions| Request {
            resource_arn: key,
            actions,
            ..sns
        };
        let generate: &[&str] = &["kms:generatedatakey", "kms:generatedatakey*", "kms:*", "*"];
        let decrypt: &[&str] = &["kms:decrypt", "kms:*", "*"];
        assert_eq!(
            access_of(Some(&key_policy), &use_key(generate)),
            Access::Allowed
        );
        assert_eq!(
            access_of(Some(&key_policy), &use_key(decrypt)),
            Access::Allowed
        );
        let root_only = json!({ "Statement": [{ "Effect": "Allow", "Principal": { "AWS": "arn:aws:iam::000000000000:root" }, "Action": "kms:*", "Resource": "*" }] }).to_string();
        assert_eq!(
            access_of(Some(&root_only), &use_key(decrypt)),
            Access::Refused
        );
    }

    #[test]
    fn wildcards() {
        for (p, t) in [
            ("*", ""),
            ("a*", "a"),
            ("a*c", "abbc"),
            ("a?c", "abc"),
            ("*b*", "abc"),
            ("a*b*c", "aXbYbZc"),
            ("a.c", "a.c"),
        ] {
            assert!(like(p, t), "{p} {t}");
        }
        for (p, t) in [
            ("", "a"),
            ("a", "ab"),
            ("a?c", "ac"),
            ("a*c", "acb"),
            ("a.c", "abc"),
            ("A", "a"),
        ] {
            assert!(!like(p, t), "{p} {t}");
        }
    }
}
