//! `web/src/server/cloudtrail/policy.ts`: the bucket policy statements CloudTrail and AWS Config
//! need to deliver to a bucket, and a check of a policy against them. Conditions are left aside:
//! the emulator doesn't require the `s3:x-amz-acl` one, and AWS's examples add it.

use regex::RegexBuilder;
use serde_json::{Map, Value, json};
use stepfunctions::domain::json::{parse, pretty};

/// The service that delivers to the bucket.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Deliverer {
    CloudTrail,
    Config,
}

impl Deliverer {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::CloudTrail => "cloudtrail",
            Self::Config => "config",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "cloudtrail" => Some(Self::CloudTrail),
            "config" => Some(Self::Config),
            _ => None,
        }
    }
}

/// One statement the service needs.
#[derive(Debug, Clone, PartialEq)]
pub struct Need {
    pub sid: &'static str,
    pub action: &'static str,
    pub resource: String,
    /// `{ StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" } }`.
    pub full_control: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NeedResult {
    pub need: Need,
    pub allowed: bool,
    pub denied: bool,
}

/// Where the service writes: "<prefix>/AWSLogs/<account>/" (Config adds "Config/").
pub fn delivery_path(service: Deliverer, prefix: &str, account: &str) -> String {
    format!(
        "{}AWSLogs/{account}/{}",
        if prefix.is_empty() {
            String::new()
        } else {
            format!("{prefix}/")
        },
        if service == Deliverer::Config {
            "Config/"
        } else {
            ""
        }
    )
}

pub fn needs_of(service: Deliverer, bucket: &str, prefix: &str, account: &str) -> Vec<Need> {
    let bucket_arn = format!("arn:aws:s3:::{bucket}");
    let write = format!("{bucket_arn}/{}*", delivery_path(service, prefix, account));
    let need = |sid, action, resource: &str, full_control| Need {
        sid,
        action,
        resource: resource.to_owned(),
        full_control,
    };
    match service {
        Deliverer::CloudTrail => vec![
            need(
                "AWSCloudTrailAclCheck",
                "s3:GetBucketAcl",
                &bucket_arn,
                false,
            ),
            need("AWSCloudTrailWrite", "s3:PutObject", &write, true),
        ],
        Deliverer::Config => vec![
            need(
                "AWSConfigBucketPermissionsCheck",
                "s3:GetBucketAcl",
                &bucket_arn,
                false,
            ),
            need(
                "AWSConfigBucketExistenceCheck",
                "s3:ListBucket",
                &bucket_arn,
                false,
            ),
            need("AWSConfigBucketDelivery", "s3:PutObject", &write, true),
        ],
    }
}

/// `statementOf`.
pub fn statement_of(service: Deliverer, n: &Need) -> Value {
    let mut s = Map::new();
    s.insert("Sid".into(), json!(n.sid));
    s.insert("Effect".into(), json!("Allow"));
    s.insert(
        "Principal".into(),
        json!({ "Service": format!("{}.amazonaws.com", service.as_str()) }),
    );
    s.insert("Action".into(), json!(n.action));
    s.insert("Resource".into(), json!(n.resource));
    if n.full_control {
        s.insert(
            "Condition".into(),
            json!({ "StringEquals": { "s3:x-amz-acl": "bucket-owner-full-control" } }),
        );
    }
    Value::Object(s)
}

fn document(statements: Vec<Value>) -> String {
    let mut doc = Map::new();
    doc.insert("Version".into(), json!("2012-10-17"));
    doc.insert("Statement".into(), Value::Array(statements));
    pretty(&Value::Object(doc))
}

/// `neededPolicyText`: the needed statements as a policy, as JSON.
pub fn needed_policy_text(service: Deliverer, needs: &[Need]) -> String {
    document(needs.iter().map(|n| statement_of(service, n)).collect())
}

/// `list`: a string, or the strings of a list.
fn list(v: Option<&Value>) -> Vec<&str> {
    match v {
        Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).collect(),
        Some(Value::String(s)) => vec![s.as_str()],
        _ => vec![],
    }
}

/// IAM's wildcards: `*` any run of characters, `?` one.
fn glob(pattern: &str, value: &str, caseless: bool) -> bool {
    let mut re = String::from("^");
    for c in pattern.chars() {
        match c {
            '*' => re.push_str(".*"),
            '?' => re.push('.'),
            c => re.push_str(&regex::escape(&c.to_string())),
        }
    }
    re.push('$');
    RegexBuilder::new(&re)
        .case_insensitive(caseless)
        .build()
        .is_ok_and(|r| r.is_match(value))
}

fn principal_matches(principal: Option<&Value>, service: Deliverer) -> bool {
    match principal {
        Some(Value::String(s)) => s == "*",
        Some(Value::Object(p)) => {
            let me = format!("{}.amazonaws.com", service.as_str());
            list(p.get("Service")).contains(&me.as_str()) || list(p.get("AWS")).contains(&"*")
        }
        _ => false,
    }
}

/// `statementsOf`: the statements of a policy, in JavaScript's key order; none when it isn't JSON.
fn statements_of(policy: Option<&str>) -> Vec<Value> {
    let Some(policy) = policy.filter(|p| !p.is_empty()) else {
        return vec![];
    };
    match parse(policy) {
        Ok(Value::Object(doc)) => match doc.get("Statement") {
            Some(Value::Array(all)) => all.clone(),
            Some(Value::Null) | Some(Value::Bool(false)) | None => vec![],
            Some(Value::String(s)) if s.is_empty() => vec![],
            Some(Value::Number(n)) if n.as_f64() == Some(0.0) => vec![],
            Some(one) => vec![one.clone()],
        },
        _ => vec![],
    }
}

fn matches(s: &Value, service: Deliverer, n: &Need) -> bool {
    principal_matches(s.get("Principal"), service)
        && list(s.get("Action"))
            .iter()
            .any(|a| glob(a, n.action, true))
        && list(s.get("Resource"))
            .iter()
            .any(|r| glob(r, &n.resource, false))
}

fn effect(s: &Value) -> Option<&str> {
    s.get("Effect").and_then(Value::as_str)
}

fn check_statements(statements: &[Value], service: Deliverer, needs: &[Need]) -> Vec<NeedResult> {
    needs
        .iter()
        .map(|n| NeedResult {
            need: n.clone(),
            allowed: statements
                .iter()
                .any(|s| effect(s) == Some("Allow") && matches(s, service, n)),
            denied: statements
                .iter()
                .any(|s| effect(s) == Some("Deny") && matches(s, service, n)),
        })
        .collect()
}

/// `checkPolicy`: for each statement the service needs, does the policy allow it, or deny it?
pub fn check_policy(policy: Option<&str>, service: Deliverer, needs: &[Need]) -> Vec<NeedResult> {
    check_statements(&statements_of(policy), service, needs)
}

/// `mergePolicy`: the policy with the needed statements added, and how many were. When the policy
/// already allows them all, it is kept (as a policy of its statements) and none is added;
/// otherwise statements with the same Sids are replaced by the needed ones, added at the end.
pub fn merge_policy(policy: Option<&str>, service: Deliverer, needs: &[Need]) -> (String, usize) {
    let statements = statements_of(policy);
    if policy.is_some_and(|p| !p.is_empty())
        && check_statements(&statements, service, needs)
            .iter()
            .all(|r| r.allowed && !r.denied)
    {
        return (document(statements), 0);
    }
    let sids: Vec<&str> = needs.iter().map(|n| n.sid).collect();
    let mut kept: Vec<Value> = statements
        .into_iter()
        .filter(|s| match s.get("Sid") {
            Some(Value::String(sid)) if !sid.is_empty() => !sids.contains(&sid.as_str()),
            _ => true,
        })
        .collect();
    kept.extend(needs.iter().map(|n| statement_of(service, n)));
    (document(kept), needs.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACCOUNT: &str = "000000000000";

    #[test]
    fn needs_each_statement() {
        let n = needs_of(Deliverer::CloudTrail, "b", "", ACCOUNT);
        assert_eq!(n[1].resource, "arn:aws:s3:::b/AWSLogs/000000000000/*");
        let n = needs_of(Deliverer::Config, "b", "p/q", ACCOUNT);
        assert_eq!(n.len(), 3);
        assert_eq!(
            n[2].resource,
            "arn:aws:s3:::b/p/q/AWSLogs/000000000000/Config/*"
        );
        let text = needed_policy_text(
            Deliverer::CloudTrail,
            &needs_of(Deliverer::CloudTrail, "b", "", ACCOUNT),
        );
        assert!(text.starts_with("{\n  \"Version\": \"2012-10-17\",\n  \"Statement\": [\n    {\n      \"Sid\": \"AWSCloudTrailAclCheck\""));
        assert!(text.contains("\"Condition\": {\n        \"StringEquals\""));
    }

    #[test]
    fn checks_and_merges_policies() {
        let needs = needs_of(Deliverer::CloudTrail, "b", "", ACCOUNT);
        let acl_only = r#"{"Version":"2012-10-17","Statement":{"Sid":"AWSCloudTrailAclCheck","Effect":"Allow","Principal":{"Service":["cloudtrail.amazonaws.com"]},"Action":"S3:GetBucket*","Resource":"arn:aws:s3:::b"}}"#;
        let r = check_policy(Some(acl_only), Deliverer::CloudTrail, &needs);
        assert_eq!((r[0].allowed, r[1].allowed), (true, false));
        let (text, added) = merge_policy(Some(acl_only), Deliverer::CloudTrail, &needs);
        assert_eq!(added, 2);
        assert_eq!(text.matches("\"Sid\"").count(), 2);
        let (again, added) = merge_policy(Some(&text), Deliverer::CloudTrail, &needs);
        assert_eq!((again, added), (text.clone(), 0));
        let deny = r#"{"Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:*","Resource":"*"},{"Sid":"x","Effect":"Deny","Principal":{"AWS":"*"},"Action":"s3:PutObject","Resource":"arn:aws:s3:::b/*"}]}"#;
        let r = check_policy(Some(deny), Deliverer::CloudTrail, &needs);
        assert!(r.iter().all(|x| x.allowed));
        assert_eq!((r[0].denied, r[1].denied), (false, true));
        let (_, added) = merge_policy(Some(deny), Deliverer::CloudTrail, &needs);
        assert_eq!(added, 2);
        assert!(
            check_policy(Some("not json"), Deliverer::Config, &needs)
                .iter()
                .all(|x| !x.allowed)
        );
        let (text, added) = merge_policy(None, Deliverer::CloudTrail, &needs);
        assert_eq!(
            (text, added),
            (needed_policy_text(Deliverer::CloudTrail, &needs), 2)
        );
    }
}
