//! The pure parts of `web/src/server/config/*.ts`: names and links of recorded resources, a rule's
//! parameters, why a managed rule decided as it did (from the resource's settings), its trigger,
//! and a configuration item as the console shows it.

use std::cmp::Ordering;

use serde_json::{Map, Value};
use shared::{aws::iso_from_millis, zod::js_trim};
use stepfunctions::domain::{
    collate::locale_cmp,
    json::{parse, pretty},
};

use super::model::{ConfigItem, ItemRecord, PasswordPolicy, Tag};
use cloudtrail::domain::labels::encode_uri_component;

/// `nameOf`: "https://127.0.0.1:9397/000000000000/q" → "q"; a bucket's name stays.
pub fn name_of(kind: &str, id: &str) -> String {
    if kind == "AWS::SQS::Queue" {
        id.rsplit('/').next().unwrap_or(id).to_owned()
    } else {
        id.to_owned()
    }
}

/// `hrefOf` of config/shared.ts: the resource's page in the console.
pub fn href_of(kind: &str, id: &str) -> Option<String> {
    match kind {
        "AWS::S3::Bucket" => Some(format!("/s3/{}", encode_uri_component(id))),
        "AWS::SQS::Queue" => Some(format!("/sqs/{}", encode_uri_component(&name_of(kind, id)))),
        _ => None,
    }
}

/// JavaScript's `String(v)` of a JSON value.
pub fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::Array(a) => a
            .iter()
            .map(|x| match x {
                Value::Null => String::new(),
                x => js_string(x),
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// `paramsOf`: a rule's parameters as strings, in JavaScript's key order.
pub fn params_of(input: Option<&str>) -> Vec<(String, String)> {
    let text = input.filter(|t| !t.is_empty()).unwrap_or("{}");
    match parse(text) {
        Ok(Value::Object(m)) => m.iter().map(|(k, v)| (k.clone(), js_string(v))).collect(),
        Ok(Value::Array(a)) => a
            .iter()
            .enumerate()
            .map(|(i, v)| (i.to_string(), js_string(v)))
            .collect(),
        Ok(Value::String(s)) => s
            .encode_utf16()
            .enumerate()
            .map(|(i, u)| (i.to_string(), String::from_utf16_lossy(&[u])))
            .collect(),
        _ => vec![],
    }
}

/// A parameter by name.
pub fn param<'a>(params: &'a [(String, String)], key: &str) -> Option<&'a str> {
    params
        .iter()
        .rev()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_str())
}

/// `tagsReason`: which required tags a resource has.
pub fn tags_reason(tags: &[(String, String)], params: &[(String, String)]) -> String {
    let mut parts = Vec::new();
    for n in 1..=6 {
        let Some(key) = param(params, &format!("tag{n}Key")).filter(|k| !k.is_empty()) else {
            continue;
        };
        let allowed: Vec<&str> = param(params, &format!("tag{n}Value"))
            .unwrap_or_default()
            .split(',')
            .map(js_trim)
            .filter(|v| !v.is_empty())
            .collect();
        let value = param(tags, key);
        let shown = |v: &str| {
            if v.is_empty() {
                "(empty)".to_owned()
            } else {
                v.to_owned()
            }
        };
        match value {
            None => parts.push(format!("No tag {key}")),
            Some(v) if !allowed.is_empty() && !allowed.contains(&v) => parts.push(format!(
                "{key} = {}, not {}",
                shown(v),
                allowed.join(" or ")
            )),
            Some(v) => parts.push(format!("Has {key} = {}", shown(v))),
        }
    }
    if parts.is_empty() {
        "The rule names no tag (tag1Key is missing).".into()
    } else {
        format!("{}.", parts.join("; "))
    }
}

/// JavaScript's `Number(text)` for a parameter.
fn js_number(text: &str) -> f64 {
    let t = js_trim(text);
    if t.is_empty() {
        return 0.0;
    }
    match t {
        "Infinity" | "+Infinity" => return f64::INFINITY,
        "-Infinity" => return f64::NEG_INFINITY,
        _ => {}
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(rest) = t.strip_prefix(prefix) {
            return i64::from_str_radix(rest, radix).map_or(f64::NAN, |n| n as f64);
        }
    }
    let lower = t.to_ascii_lowercase();
    if lower.contains("inf") || lower.contains("nan") {
        return f64::NAN;
    }
    t.parse().unwrap_or(f64::NAN)
}

/// A number as JavaScript writes it in a string.
fn js_number_text(n: f64) -> String {
    if n.is_nan() {
        "NaN".into()
    } else if n.is_infinite() {
        if n > 0.0 { "Infinity" } else { "-Infinity" }.into()
    } else if n.fract() == 0.0 && n.abs() < 1e21 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

/// `passwordReason`: how the account's password policy falls short of the rule.
pub fn password_reason(p: Option<&PasswordPolicy>, params: &[(String, String)]) -> String {
    let Some(p) = p else {
        return "The account has no password policy.".into();
    };
    let want = |key: &str, fallback: bool| match param(params, key).filter(|v| !v.is_empty()) {
        Some(v) => v.to_lowercase() == "true",
        None => fallback,
    };
    let num = |key: &str, default: &str| {
        js_number(
            param(params, key)
                .filter(|v| !v.is_empty())
                .unwrap_or(default),
        )
    };
    let mut misses = Vec::new();
    if want("RequireUppercaseCharacters", true) && !p.uppercase {
        misses.push("no upper case required".to_owned());
    }
    if want("RequireLowercaseCharacters", true) && !p.lowercase {
        misses.push("no lower case required".to_owned());
    }
    if want("RequireSymbols", true) && !p.symbols {
        misses.push("no symbols required".to_owned());
    }
    if want("RequireNumbers", true) && !p.numbers {
        misses.push("no numbers required".to_owned());
    }
    let min = num("MinimumPasswordLength", "14");
    let length = p.min_length.unwrap_or_default();
    if (length as f64) < min {
        misses.push(format!(
            "minimum length {length}, under {}",
            js_number_text(min)
        ));
    }
    let reuse = num("PasswordReusePrevention", "24");
    let remembers = p.reuse_prevention.unwrap_or_default();
    if (remembers as f64) < reuse {
        misses.push(format!(
            "remembers {remembers} old passwords, under {}",
            js_number_text(reuse)
        ));
    }
    let age = num("MaxPasswordAge", "90");
    match p.max_age.filter(|a| *a != 0) {
        None => misses.push("passwords never expire".to_owned()),
        Some(a) if (a as f64) > age => misses.push(format!(
            "passwords last {a} days, over {}",
            js_number_text(age)
        )),
        Some(_) => {}
    }
    if misses.is_empty() {
        "The password policy meets every setting of the rule.".into()
    } else {
        format!("The password policy falls short: {}.", misses.join(", "))
    }
}

/// The rank of a result on a rule's page: the worst first.
fn rank(compliance: &str) -> Option<u8> {
    match compliance {
        "NON_COMPLIANT" => Some(0),
        "INSUFFICIENT_DATA" => Some(1),
        "NOT_APPLICABLE" => Some(2),
        "COMPLIANT" => Some(3),
        _ => None,
    }
}

/// `ORDER[a] - ORDER[b] || a.name.localeCompare(b.name)`.
pub fn result_order(a: (&str, &str), b: (&str, &str)) -> Ordering {
    let by_rank = match (rank(a.0), rank(b.0)) {
        (Some(x), Some(y)) => x.cmp(&y),
        _ => Ordering::Equal,
    };
    by_rank.then_with(|| locale_cmp(a.1, b.1))
}

/// A rule's trigger in words.
pub fn trigger_of(max_frequency: Option<&str>, message_type: Option<&str>) -> String {
    match max_frequency.filter(|f| !f.is_empty()) {
        Some(f) => format!("Periodic ({})", f.replace('_', " ").to_lowercase()),
        None if message_type == Some("ScheduledNotification") => "Periodic".into(),
        None => "When a resource in scope changes".into(),
    }
}

/// `reason.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())`.
pub fn reason_in_sentence(reason: &str) -> String {
    let r = reason.strip_suffix('.').unwrap_or(reason);
    let mut chars = r.chars();
    match chars.next() {
        Some(c) if c != '\n' && c != '\r' && c != '\u{2028}' && c != '\u{2029}' => {
            format!("{}{}", c.to_lowercase(), chars.as_str())
        }
        _ => r.to_owned(),
    }
}

/// `pretty` of resources.ts for a configuration: JSON when it is, the text otherwise.
fn pretty_text(v: Option<&str>) -> Option<String> {
    let v = v.filter(|v| !v.is_empty())?;
    Some(parse(v).map_or_else(|_| v.to_owned(), |j| pretty(&j)))
}

/// `itemOf`.
pub fn item_of(c: &ItemRecord) -> ConfigItem {
    let supplementary = (!c.supplementary.is_empty()).then(|| {
        let mut m = Map::new();
        for (k, v) in &c.supplementary {
            m.insert(
                k.clone(),
                parse(v).unwrap_or_else(|_| Value::String(v.clone())),
            );
        }
        // Object.fromEntries: integer keys first, as JavaScript orders them.
        let ordered = parse(&Value::Object(m).to_string()).unwrap_or(Value::Null);
        pretty(&ordered)
    });
    ConfigItem {
        time: c.time_ms.map(iso_from_millis),
        status: c.status.clone().unwrap_or_default(),
        configuration: pretty_text(c.configuration.as_deref()),
        supplementary,
        tags: c
            .tags
            .iter()
            .map(|(key, value)| Tag {
                key: key.clone(),
                value: value.clone(),
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kv(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    #[test]
    fn names_and_links_resources() {
        let q = "https://127.0.0.1:9397/000000000000/q";
        assert_eq!(name_of("AWS::SQS::Queue", q), "q");
        assert_eq!(href_of("AWS::SQS::Queue", q).as_deref(), Some("/sqs/q"));
        assert_eq!(href_of("AWS::S3::Bucket", "b").as_deref(), Some("/s3/b"));
        assert_eq!(href_of("AWS::::Account", "1"), None);
    }

    #[test]
    fn reads_parameters() {
        assert_eq!(
            params_of(Some(r#"{"b":1,"2":true,"a":"x","n":null,"l":[1,null]}"#)),
            kv(&[
                ("2", "true"),
                ("b", "1"),
                ("a", "x"),
                ("n", "null"),
                ("l", "1,")
            ])
        );
        assert!(params_of(Some("nope")).is_empty());
        assert!(params_of(None).is_empty());
    }

    #[test]
    fn explains_tags() {
        let params = kv(&[
            ("tag1Key", "Project"),
            ("tag1Value", "a, b"),
            ("tag2Key", "Owner"),
        ]);
        assert_eq!(
            tags_reason(&kv(&[("Project", "c")]), &params),
            "Project = c, not a or b; No tag Owner."
        );
        assert_eq!(
            tags_reason(&kv(&[("Project", "a"), ("Owner", "")]), &params),
            "Has Project = a; Has Owner = (empty)."
        );
        assert_eq!(
            tags_reason(&[], &[]),
            "The rule names no tag (tag1Key is missing)."
        );
    }

    #[test]
    fn explains_password_policies() {
        assert_eq!(
            password_reason(None, &[]),
            "The account has no password policy."
        );
        let weak = PasswordPolicy {
            min_length: Some(8),
            numbers: true,
            ..Default::default()
        };
        assert_eq!(
            password_reason(Some(&weak), &[]),
            "The password policy falls short: no upper case required, no lower case required, no symbols required, minimum length 8, under 14, remembers 0 old passwords, under 24, passwords never expire."
        );
        let strong = PasswordPolicy {
            uppercase: true,
            lowercase: true,
            symbols: true,
            numbers: true,
            min_length: Some(14),
            reuse_prevention: Some(24),
            max_age: Some(120),
        };
        assert_eq!(
            password_reason(Some(&strong), &kv(&[("MaxPasswordAge", "0x64")])),
            "The password policy falls short: passwords last 120 days, over 100."
        );
        assert_eq!(
            password_reason(Some(&strong), &kv(&[("MaxPasswordAge", "120")])),
            "The password policy meets every setting of the rule."
        );
    }

    #[test]
    fn orders_and_words_results() {
        let mut v = [
            ("COMPLIANT", "a"),
            ("NON_COMPLIANT", "z"),
            ("NON_COMPLIANT", "b"),
        ];
        v.sort_by(|a, b| result_order(*a, *b));
        assert_eq!(
            v,
            [
                ("NON_COMPLIANT", "b"),
                ("NON_COMPLIANT", "z"),
                ("COMPLIANT", "a")
            ]
        );
        assert_eq!(
            trigger_of(Some("TwentyFour_Hours"), None),
            "Periodic (twentyfour hours)"
        );
        assert_eq!(trigger_of(None, Some("ScheduledNotification")), "Periodic");
        assert_eq!(trigger_of(None, None), "When a resource in scope changes");
        assert_eq!(reason_in_sentence("Versioning is on."), "versioning is on");
    }

    #[test]
    fn shows_configuration_items() {
        let item = ItemRecord {
            time_ms: Some(0),
            configuration: Some(r#"{"name":"b"}"#.into()),
            supplementary: kv(&[("Z", r#"{"s":null}"#), ("1", "plain")]),
            tags: kv(&[("Project", "tf25")]),
            ..Default::default()
        };
        let c = item_of(&item);
        assert_eq!(c.time.as_deref(), Some("1970-01-01T00:00:00.000Z"));
        assert_eq!(c.configuration.as_deref(), Some("{\n  \"name\": \"b\"\n}"));
        assert_eq!(
            c.supplementary.as_deref(),
            Some("{\n  \"1\": \"plain\",\n  \"Z\": {\n    \"s\": null\n  }\n}")
        );
        assert_eq!(c.status, "");
    }
}
