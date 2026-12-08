//! The checks of `web/src/features/config/schemas/config-schemas.ts`, with Zod's messages, in the
//! same order.

use std::sync::LazyLock;

use cloudtrail::http::dto::{boolean_or, bucket, prefix};
use cloudwatch::http::checks::{Rule, list, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim},
};
use stepfunctions::domain::json::parse;

use crate::domain::{
    RuleBody, SetupBody,
    catalog::{MANAGED_RULES, rule_of},
};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static RULE_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_.-]+$"));
static ROLE_ARN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9_+=,.@/-]{1,512}$"));
static RESOURCE_TYPE: LazyLock<Regex> = LazyLock::new(|| re(r"^AWS::[A-Za-z0-9]*::[A-Za-z0-9]+$"));

const TYPE_MESSAGE: &str = "A resource type such as AWS::S3::Bucket";

fn rule_name_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(1, "Enter a name"),
        Rule::Max(128, "At most 128 characters"),
        Rule::Matches(
            &RULE_NAME,
            "Letters, numbers, periods, underscores and dashes",
        ),
    ]
}

fn type_rules() -> [Rule<'static>; 1] {
    [Rule::Matches(&RESOURCE_TYPE, TYPE_MESSAGE)]
}

fn rule_name(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(issues, m, "name", true, &rule_name_rules()).unwrap_or_default()
}

pub fn rule_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let name = rule_name(&mut issues, m);
    issues.finish()?;
    Ok(name)
}

/// `z.union([z.literal(""), resourceType]).default("")`.
pub fn resources_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let kind = match m.get("type") {
        None => String::new(),
        Some(Value::String(s)) if s.is_empty() => String::new(),
        Some(Value::String(s)) => {
            let t = js_trim(s);
            issues.check(RESOURCE_TYPE.is_match(t), "type", TYPE_MESSAGE);
            t.to_owned()
        }
        Some(_) => {
            issues.fatal("type", "Invalid input");
            String::new()
        }
    };
    issues.finish()?;
    Ok(kind)
}

pub fn resource_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let kind = text(&mut issues, m, "type", true, &type_rules()).unwrap_or_default();
    let id = text(
        &mut issues,
        m,
        "id",
        true,
        &[
            Rule::Min(1, "A resource ID"),
            Rule::Max(1024, "Too big: expected string to have <=1024 characters"),
        ],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok((kind, id))
}

pub fn setup_body(input: Option<&Value>) -> Result<SetupBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let role_arn = text(
        &mut issues,
        m,
        "roleArn",
        true,
        &[Rule::Matches(&ROLE_ARN, "Pick a role")],
    )
    .unwrap_or_default();
    let bucket = bucket(&mut issues, m);
    let prefix = prefix(&mut issues, m);
    let start = boolean_or(&mut issues, m, "start", true);
    issues.finish()?;
    Ok(SetupBody {
        role_arn,
        bucket,
        prefix,
        start,
    })
}

/// `z.record(z.string(), z.string().trim().max(256)).default({})`: the entries in JavaScript's
/// key order (integer keys first).
fn params(issues: &mut Issues, m: &Map<String, Value>) -> Vec<(String, String)> {
    let value = m.get("params");
    let entries = match value {
        None => return vec![],
        Some(Value::Object(map)) => match parse(&Value::Object(map.clone()).to_string()) {
            Ok(Value::Object(ordered)) => ordered,
            _ => map.clone(),
        },
        Some(other) => {
            issues.fatal("params", zod::expected("record", Some(other)));
            return vec![];
        }
    };
    let mut out = Vec::new();
    for (k, v) in entries {
        if let Some(s) = text_of(
            issues,
            "params",
            Some(&v),
            true,
            &[Rule::Max(256, "At most 256 characters")],
        ) {
            out.push((k, s));
        }
    }
    out
}

pub fn rule_body(input: Option<&Value>) -> Result<RuleBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = rule_name(&mut issues, m);
    let identifier = match m.get("identifier").and_then(Value::as_str) {
        Some(id) if MANAGED_RULES.iter().any(|r| r.id == id) => id.to_owned(),
        _ => {
            issues.fatal("identifier", "Pick a managed rule");
            String::new()
        }
    };
    let params = params(&mut issues, m);
    let types = list(
        &mut issues,
        m,
        "types",
        Some(vec![]),
        &[Rule::Max(10, "Too big: expected array to have <=10 items")],
        |issues, v| text_of(issues, "types", Some(v), true, &type_rules()),
    )
    .unwrap_or_default();
    if !issues.aborted()
        && let Some(rule) = rule_of(&identifier)
    {
        let get = |key: &str| {
            params
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.as_str())
        };
        for p in rule.params {
            if p.required && get(p.key).is_none_or(str::is_empty) {
                issues.add("params", format!("Enter the {}", p.label.to_lowercase()));
            }
        }
        for (key, _) in &params {
            if !rule.params.iter().any(|p| p.key == key) {
                issues.add("params", format!("{} takes no {key}", rule.id));
            }
        }
        let allowed = rule.scope_choices.unwrap_or(rule.types);
        for t in &types {
            if !allowed.contains(&t.as_str()) {
                issues.add("types", format!("{} can't check {t}", rule.id));
            }
        }
    }
    issues.finish()?;
    Ok(RuleBody {
        name,
        identifier,
        params,
        types,
    })
}

pub fn evaluate_body(input: Option<&Value>) -> Result<Vec<String>, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let names = list(
        &mut issues,
        m,
        "names",
        None,
        &[
            Rule::Min(1, "Pick a rule"),
            Rule::Max(25, "At most 25 rules"),
        ],
        |issues, v| text_of(issues, "names", Some(v), true, &rule_name_rules()),
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(names)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_rules_as_zod() {
        let ok = rule_body(Some(&json!({ "name": "r1", "identifier": "REQUIRED_TAGS", "params": { "tag1Key": " Project ", "tag1Value": "" }, "types": ["AWS::SQS::Queue"] }))).unwrap();
        assert_eq!(
            ok.params,
            [
                ("tag1Key".to_owned(), "Project".to_owned()),
                ("tag1Value".to_owned(), String::new())
            ]
        );
        let e = rule_body(Some(&json!({ "name": "r1", "identifier": "REQUIRED_TAGS", "params": { "b": "x", "2": "y" }, "types": ["AWS::EC2::Volume"] }))).unwrap_err();
        assert_eq!(e.message, "Enter the tag key");
        assert_eq!(
            fields(e),
            json!({
                "params": ["Enter the tag key", "REQUIRED_TAGS takes no 2", "REQUIRED_TAGS takes no b"],
                "types": ["REQUIRED_TAGS can't check AWS::EC2::Volume"],
            })
        );
        let e = rule_body(Some(&json!({ "name": "bad name", "params": [] }))).unwrap_err();
        assert_eq!(
            fields(e),
            json!({
                "name": ["Letters, numbers, periods, underscores and dashes"],
                "identifier": ["Pick a managed rule"],
                "params": ["Invalid input: expected record, received array"],
            })
        );
    }

    #[test]
    fn checks_the_rest() {
        assert_eq!(
            fields(evaluate_body(Some(&json!({ "names": [] }))).unwrap_err()),
            json!({ "names": ["Pick a rule"] })
        );
        assert_eq!(
            fields(evaluate_body(Some(&json!({}))).unwrap_err()),
            json!({ "names": ["Invalid input: expected array, received undefined"] })
        );
        assert_eq!(resources_query(&json!({})).unwrap(), "");
        assert_eq!(
            resources_query(&json!({ "type": " AWS::S3::Bucket" })).unwrap(),
            "AWS::S3::Bucket"
        );
        assert_eq!(
            fields(resources_query(&json!({ "type": "S3" })).unwrap_err()),
            json!({ "type": [TYPE_MESSAGE] })
        );
        let e = setup_body(Some(
            &json!({ "roleArn": "arn:aws:iam::12:role/x", "bucket": "b" }),
        ))
        .unwrap_err();
        assert_eq!(
            fields(e),
            json!({
                "roleArn": ["Pick a role"],
                "bucket": [
                    "Pick a bucket",
                    "A bucket name: lowercase letters, numbers, periods and dashes"
                ]
            })
        );
        let s = setup_body(Some(&json!({ "roleArn": "arn:aws:iam::000000000000:role/tf25-config", "bucket": "tf25-logs" }))).unwrap();
        assert!(s.start);
        assert_eq!(
            resource_query(&json!({ "type": "AWS::S3::Bucket", "id": " b " }))
                .unwrap()
                .1,
            "b"
        );
    }
}
