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

#[cfg(test)]
mod tests {
    use super::*;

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
