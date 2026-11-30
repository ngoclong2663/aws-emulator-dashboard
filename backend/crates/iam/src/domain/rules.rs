//! Pure IAM rules, unit tested.

use std::sync::LazyLock;

use percent_encoding::percent_decode_str;
use regex::Regex;
use serde_json::Value;

static NAME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\w+=,.@-]+$").expect("valid regex"));
static PATH: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(/|/[\x21-\x7E]*/)$").expect("valid regex"));

pub fn validate_name(name: &str, label: &str, max: usize) -> Result<(), String> {
    if name.is_empty() {
        return Err(format!("Enter a {label}"));
    }
    if name.len() > max {
        return Err(format!("At most {max} characters"));
    }
    if !NAME.is_match(name) {
        return Err("Use letters, digits and + = , . @ _ - only".into());
    }
    Ok(())
}

pub fn validate_path(path: &str) -> Result<(), String> {
    if PATH.is_match(path) {
        Ok(())
    } else {
        Err("A path starts and ends with /, for example /dev/".into())
    }
}

/// A JSON policy document with a Statement. The emulator does the full validation.
pub fn validate_policy_document(text: &str) -> Result<(), String> {
    match serde_json::from_str::<Value>(text.trim()) {
        Ok(Value::Object(doc)) if doc.contains_key("Statement") => Ok(()),
        Ok(_) => Err("A policy needs a Statement".into()),
        Err(e) => Err(format!("Invalid JSON: {e}")),
    }
}

/// IAM returns policy documents URL-encoded. Decode and pretty-print for display.
pub fn pretty_policy(raw: &str) -> String {
    let decoded = percent_decode_str(raw)
        .decode_utf8()
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw.to_owned());
    match serde_json::from_str::<Value>(&decoded) {
        Ok(value) => serde_json::to_string_pretty(&value).unwrap_or(decoded),
        Err(_) => decoded,
    }
}

/// Principals named in a trust policy: services, AWS principals and federated providers.
pub fn trusted_entities(raw_trust_policy: &str) -> Vec<String> {
    let Ok(doc) = serde_json::from_str::<Value>(&pretty_policy(raw_trust_policy)) else {
        return Vec::new();
    };
    let statements = match doc.get("Statement") {
        Some(Value::Array(items)) => items.clone(),
        Some(single) => vec![single.clone()],
        None => Vec::new(),
    };
    let mut out: Vec<String> = Vec::new();
    for statement in statements {
        match statement.get("Principal") {
            Some(Value::String(s)) if s == "*" => out.push("Anyone (*)".into()),
            Some(Value::Object(map)) => {
                for value in map.values() {
                    match value {
                        Value::String(s) => out.push(s.clone()),
                        Value::Array(items) => {
                            out.extend(items.iter().filter_map(|v| v.as_str().map(str::to_owned)))
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    out.dedup();
    out
}

pub fn is_aws_managed(arn: &str) -> bool {
    arn.starts_with("arn:aws:iam::aws:")
}

pub fn is_service_linked(path: &str) -> bool {
    path.starts_with("/aws-service-role/")
}

static POLICY_ARN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^arn:aws:iam::(aws|\d{12}):policy/.+").expect("valid regex"));

pub fn validate_policy_arn(arn: &str) -> Result<(), String> {
    if POLICY_ARN.is_match(arn) {
        Ok(())
    } else {
        Err("Not a policy ARN".into())
    }
}

static PRINCIPAL_ARN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^arn:aws:iam::\d{12}:(user|role|group)/.+").expect("valid regex")
});
static ACTION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-z0-9-]+:[A-Za-z0-9*]+$").expect("valid regex"));
static VERSION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^v\d+$").expect("valid regex"));

/// Returns the field at fault and what to tell the user.
pub fn validate_simulation(
    principal: &str,
    actions: &[String],
    resources: &[String],
) -> Result<(), (&'static str, &'static str)> {
    if !PRINCIPAL_ARN.is_match(principal) {
        return Err(("principalArn", "Not a user, role or group ARN"));
    }
    if actions.is_empty() {
        return Err(("actions", "Enter at least one action"));
    }
    if actions.len() > 50 {
        return Err(("actions", "At most 50 actions"));
    }
    if !actions.iter().all(|a| ACTION.is_match(a)) {
        return Err(("actions", "An action looks like s3:GetObject"));
    }
    if resources.len() > 20 {
        return Err(("resources", "At most 20 resources"));
    }
    if !resources
        .iter()
        .all(|r| r == "*" || (r.starts_with("arn:") && r.len() > 4))
    {
        return Err(("resources", "A resource is an ARN or *"));
    }
    Ok(())
}

pub fn is_version_id(id: &str) -> bool {
    VERSION.is_match(id)
}

/// v10 comes after v9.
pub fn version_number(id: &str) -> u64 {
    id.trim_start_matches('v').parse().unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_order_of_policy_keys() {
        let raw = r#"{"Version":"2012-10-17","Statement":[{"Sid":"A","Effect":"Allow","Action":"s3:*"}]}"#;
        let pretty = pretty_policy(raw);
        let at = |key: &str| pretty.find(key).unwrap();
        assert!(at("Version") < at("Statement"));
        assert!(at("Sid") < at("Effect") && at("Effect") < at("Action"));
    }

    #[test]
    fn checks_simulations() {
        let user = "arn:aws:iam::000000000000:user/alice";
        let list = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let field = |p: &str, a: &[&str], r: &[&str]| {
            validate_simulation(p, &list(a), &list(r))
                .err()
                .map(|e| e.0)
        };
        assert_eq!(
            field(user, &["s3:GetObject", "s3:*"], &["*", "arn:aws:s3:::b"]),
            None
        );
        assert_eq!(field("alice", &["s3:GetObject"], &[]), Some("principalArn"));
        assert_eq!(field(user, &[], &[]), Some("actions"));
        assert_eq!(field(user, &["GetObject"], &[]), Some("actions"));
        assert_eq!(field(user, &["s3:GetObject"], &["b"]), Some("resources"));
    }

    #[test]
    fn orders_versions_by_number() {
        assert!(version_number("v10") > version_number("v9"));
        assert!(is_version_id("v12") && !is_version_id("12") && !is_version_id("vx"));
    }

    #[test]
    fn decodes_and_pretty_prints() {
        let raw = "%7B%22Version%22%3A%222012-10-17%22%7D";
        assert_eq!(pretty_policy(raw), "{\n  \"Version\": \"2012-10-17\"\n}");
    }

    #[test]
    fn finds_trusted_services() {
        let trust = r#"{"Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}"#;
        assert_eq!(
            trusted_entities(trust),
            vec!["lambda.amazonaws.com".to_owned()]
        );
    }

    #[test]
    fn validates_names_and_paths() {
        assert!(validate_name("ci-deployer", "user name", 64).is_ok());
        assert!(validate_name("bad name", "user name", 64).is_err());
        assert!(validate_path("/ci/").is_ok());
        assert!(validate_path("ci").is_err());
    }

    #[test]
    fn policy_documents_need_statements() {
        assert!(validate_policy_document(r#"{"Version":"2012-10-17","Statement":[]}"#).is_ok());
        assert!(validate_policy_document("{}").is_err());
        assert!(validate_policy_document("not json").is_err());
    }
}
