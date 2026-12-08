//! `web/src/server/cloudtrail/events.ts`: an event's summary (who, what, on which resource), the
//! history's filters, and the explanation of one call.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::aws::iso_from_millis;
use stepfunctions::domain::json::{parse, pretty};

use super::{
    labels::{encode_uri_component, event_source_of, service_of, tagged_href, utc},
    model::{Check, Event, EventRecord, EventResource, EventSummary, EventsQuery, check},
};

const EMULATOR_USER: &str = "emulator";

/// An event's JSON (`CloudTrailEvent`), in JavaScript's key order; `{}` when it isn't JSON.
pub fn record_of(text: Option<&str>) -> Map<String, Value> {
    match parse(text.unwrap_or("{}")) {
        Ok(Value::Object(m)) => m,
        _ => Map::new(),
    }
}

/// A string field (`r.x` when it is a string; undefined and null are None).
fn s<'a>(m: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    m.get(key).and_then(Value::as_str)
}

/// `str`: a string that isn't empty.
fn non_empty<'a>(m: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    s(m, key).filter(|v| !v.is_empty())
}

fn object<'a>(m: &'a Map<String, Value>, key: &str) -> Option<&'a Map<String, Value>> {
    m.get(key).and_then(Value::as_object)
}

/// `"a/b/c".split("/").pop()`.
fn last(text: &str, sep: char) -> &str {
    text.rsplit(sep).next().unwrap_or(text)
}

/// `userOf`: "ana" for a user, "p25-op/ana" for an assumed role's session, the service for a
/// service. Returns (user, type).
pub fn user_of(r: &Map<String, Value>, fallback: Option<&str>) -> (String, String) {
    let empty = Map::new();
    let id = object(r, "userIdentity").unwrap_or(&empty);
    let kind = s(id, "type").unwrap_or_default();
    if kind == "AssumedRole"
        && let Some(arn) = non_empty(id, "arn")
    {
        let user = arn.split(":assumed-role/").nth(1).unwrap_or(arn);
        return (user.to_owned(), kind.to_owned());
    }
    if kind == "Root" {
        return ("root".into(), kind.to_owned());
    }
    if kind == "AWSService" {
        let by = s(id, "invokedBy").unwrap_or("an AWS service");
        return (by.to_owned(), kind.to_owned());
    }
    let user = s(id, "userName")
        .or(fallback)
        .or_else(|| s(id, "arn"))
        .unwrap_or("unknown");
    let kind = if kind.is_empty() { "IAMUser" } else { kind };
    (user.to_owned(), kind.to_owned())
}

/// Made by the emulator itself: its own SDK (Rust), on Linux.
fn is_internal(r: &Map<String, Value>) -> bool {
    let agent = s(r, "userAgent").unwrap_or_default();
    agent.contains("aws-sdk-rust") && agent.contains("os/linux")
}

fn resource(kind: &str, name: &str, href: Option<String>) -> Option<EventResource> {
    Some(EventResource {
        kind: kind.to_owned(),
        name: name.to_owned(),
        href,
    })
}

fn trail_href(name: &str) -> String {
    format!(
        "/cloudtrail/trail?name={}",
        encode_uri_component(last(name, '/'))
    )
}

/// `resourceOf`: what the call acted on, from the event's own resources first, then its request
/// parameters (over its response elements).
pub fn resource_of(e: Option<&EventRecord>, r: &Map<String, Value>) -> Option<EventResource> {
    if let Some((kind, name)) = e.and_then(|e| {
        e.resources
            .iter()
            .find_map(|(t, n)| n.as_deref().filter(|n| !n.is_empty()).map(|n| (t, n)))
    }) {
        let kind = kind.as_deref().unwrap_or_default();
        let href = (kind == "AWS::CloudTrail::Trail").then(|| trail_href(name));
        let shown = kind
            .strip_prefix("AWS::")
            .unwrap_or(kind)
            .replacen("::", " ", 1);
        return resource(&shown, name, href);
    }
    let mut p = Map::new();
    for key in ["responseElements", "requestParameters"] {
        if let Some(m) = object(r, key) {
            for (k, v) in m {
                p.insert(k.clone(), v.clone());
            }
        }
    }
    let source = s(r, "eventSource").unwrap_or_default();
    let tagged = |service: &str, kind: &str, id: &str| tagged_href(service, kind, id, "");
    if let Some(bucket) = non_empty(&p, "bucketName") {
        return resource("S3 bucket", bucket, tagged("s3", "bucket", bucket));
    }
    let queue = non_empty(&p, "queueName")
        .or_else(|| non_empty(&p, "queueUrl").map(|u| last(u, '/')))
        .filter(|q| !q.is_empty());
    if let Some(queue) = queue {
        return resource("SQS queue", queue, tagged("sqs", "queue", queue));
    }
    if let Some(table) = non_empty(&p, "tableName") {
        return resource("DynamoDB table", table, tagged("dynamodb", "table", table));
    }
    if let Some(f) = non_empty(&p, "functionName") {
        let parts: Vec<&str> = f.split(':').collect();
        let name = if parts.len() > 6 { parts[6] } else { f };
        return resource("Lambda function", name, tagged("lambda", "function", name));
    }
    if source.starts_with("iam.") {
        if let Some(role) = non_empty(&p, "roleName") {
            return resource("IAM role", role, tagged("iam", "role", role));
        }
        if let Some(user) = non_empty(&p, "userName") {
            return resource("IAM user", user, tagged("iam", "user", user));
        }
        if let Some(policy) = non_empty(&p, "policyArn").or_else(|| non_empty(&p, "policyName")) {
            return resource("IAM policy", policy, None);
        }
    }
    if let Some(topic) = non_empty(&p, "topicArn") {
        let name = last(topic, ':');
        return resource("SNS topic", name, tagged_href("sns", "topic", name, topic));
    }
    if source.starts_with("cloudtrail.")
        && let Some(name) = non_empty(&p, "name").or_else(|| non_empty(&p, "trailName"))
    {
        return resource("CloudTrail trail", last(name, '/'), Some(trail_href(name)));
    }
    if source.starts_with("config.") {
        let rule = non_empty(&p, "configRuleName")
            .or_else(|| object(&p, "configRule").and_then(|c| non_empty(c, "configRuleName")));
        if let Some(rule) = rule {
            let href = format!("/config/rule?name={}", encode_uri_component(rule));
            return resource("Config rule", rule, Some(href));
        }
    }
    if let Some(machine) = non_empty(&p, "stateMachineArn") {
        let href = format!(
            "/stepfunctions/machine?arn={}",
            encode_uri_component(machine)
        );
        return resource("State machine", last(machine, ':'), Some(href));
    }
    if let Some(group) = non_empty(&p, "groupId") {
        return resource("Security group", group, None);
    }
    if let Some(instance) = non_empty(&p, "instanceId") {
        return resource(
            "EC2 instance",
            instance,
            tagged("ec2", "instance", instance),
        );
    }
    let named = p.get("name").is_some_and(truthy) && source.starts_with("secretsmanager.");
    let secret =
        non_empty(&p, "secretId").or_else(|| named.then(|| non_empty(&p, "name")).flatten());
    if let Some(secret) = secret {
        return resource("Secret", secret, None);
    }
    if source.starts_with("ssm.")
        && let Some(parameter) = non_empty(&p, "name")
    {
        return resource(
            "Parameter",
            parameter,
            tagged("ssm", "parameter", parameter),
        );
    }
    None
}

/// JavaScript's truthiness of a JSON value.
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// `summaryOf`.
pub fn summary_of(e: &EventRecord) -> EventSummary {
    let r = record_of(e.cloud_trail_event.as_deref());
    summary_with(e, &r)
}

fn summary_with(e: &EventRecord, r: &Map<String, Value>) -> EventSummary {
    let (user, kind) = user_of(r, e.username.as_deref());
    let source = s(r, "eventSource")
        .map(str::to_owned)
        .or_else(|| e.event_source.clone())
        .unwrap_or_default();
    EventSummary {
        id: e.event_id.clone().unwrap_or_default(),
        time: e
            .event_time_ms
            .map(iso_from_millis)
            .or_else(|| s(r, "eventTime").map(str::to_owned)),
        name: e
            .event_name
            .clone()
            .or_else(|| s(r, "eventName").map(str::to_owned))
            .unwrap_or_default(),
        service: service_of(&source),
        source,
        by_emulator: kind == "IAMUser" && user == EMULATOR_USER,
        user,
        user_type: kind,
        read_only: r
            .get("readOnly")
            .and_then(Value::as_bool)
            .unwrap_or_else(|| e.read_only.as_deref() == Some("true")),
        category: s(r, "eventCategory").unwrap_or("Management").to_owned(),
        error: s(r, "errorCode").map(str::to_owned),
        error_message: s(r, "errorMessage").map(str::to_owned),
        resource: resource_of(Some(e), r),
        internal: is_internal(r),
    }
}

/// `lookupOf`: the most selective filter goes to CloudTrail (it takes one); the rest are applied
/// here. (AttributeKey, AttributeValue).
pub fn lookup_of(q: &EventsQuery) -> Option<(String, String)> {
    if !q.name.is_empty() {
        return Some(("EventName".into(), q.name.clone()));
    }
    if !q.user.is_empty() {
        return Some(("Username".into(), q.user.clone()));
    }
    if !q.source.is_empty() {
        return Some(("EventSource".into(), event_source_of(&q.source)));
    }
    if q.read_only != "all" {
        return Some(("ReadOnly".into(), q.read_only.clone()));
    }
    None
}

/// `keep`: whether an event passes the filters CloudTrail didn't apply.
pub fn keep(e: &EventSummary, q: &EventsQuery) -> bool {
    if !q.name.is_empty() && e.name != q.name {
        return false;
    }
    if !q.user.is_empty() && e.user != q.user && last(&e.user, '/') != q.user {
        return false;
    }
    if !q.source.is_empty() && e.source != event_source_of(&q.source) {
        return false;
    }
    if q.read_only != "all" && e.read_only.to_string() != q.read_only {
        return false;
    }
    if q.errors == "true" && e.error.is_none() {
        return false;
    }
    true
}

/// `pretty` of events.ts: an object or list with something in it, as JSON; otherwise null.
fn pretty_object(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::Object(m) if !m.is_empty() => Some(pretty(&Value::Object(m.clone()))),
        Value::Array(a) if !a.is_empty() => Some(pretty(&Value::Array(a.clone()))),
        _ => None,
    }
}

static REFUSED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)AccessDenied|UnauthorizedOperation|NotAuthorized").expect("a valid pattern")
});

fn checks_of(e: &EventSummary, r: &Map<String, Value>) -> Vec<Check> {
    let mut checks = Vec::new();
    if e.internal {
        checks.push(check("Who", "info", "The emulator itself made this call (its user agent is the emulator's own SDK, on Linux). AWS Config's recorder makes calls like it, for every bucket and queue about twice a second, while it records."));
    } else if e.by_emulator {
        checks.push(check("Who", "info", "Credited to the emulator's own user. In AWS Emulator, calls by any other IAM user are credited to it too, so another user may have made it. Calls under an assumed role are credited to the role."));
    } else if e.user_type == "AssumedRole" {
        let mut parts = e.user.split('/');
        let role = parts.next().unwrap_or_default();
        let session: Vec<&str> = parts.collect();
        let session = session.join("/");
        let session = if session.is_empty() {
            "(none)"
        } else {
            &session
        };
        checks.push(check(
            "Who",
            "pass",
            format!("The role {role}, in the session {session}."),
        ));
    } else {
        let who = if e.user_type == "IAMUser" {
            "The IAM user"
        } else if e.user_type.is_empty() {
            "The caller"
        } else {
            &e.user_type
        };
        checks.push(check("Who", "pass", format!("{who} {}.", e.user)));
    }
    let detail = e
        .error_message
        .as_deref()
        .filter(|m| !m.is_empty())
        .map(|m| format!(": {m}"))
        .unwrap_or_default();
    match &e.error {
        Some(err) if REFUSED.is_match(err) => checks.push(check(
            "Result",
            "fail",
            format!("Refused ({err}){detail}. The caller's policies don't allow it: open the user or role to see what they may do."),
        )),
        Some(err) => checks.push(check(
            "Result",
            "fail",
            format!("Failed with {err}{detail}."),
        )),
        None => checks.push(check("Result", "pass", "Succeeded.")),
    }
    let kind = if e.read_only { "A read" } else { "A write" };
    let category = if e.category == "Data" {
        "a data event: only trails that select data events record it"
    } else {
        "a management event: trails record it, and event history keeps it (for 90 days on AWS; here, among the newest 20,000 or so calls)"
    };
    checks.push(check("Kind", "info", format!("{kind}, {category}.")));
    if !r.get("sourceIPAddress").is_some_and(truthy) {
        checks.push(check(
            "Where from",
            "info",
            "The emulator doesn't record the caller's IP address.",
        ));
    }
    checks
}

/// `verdictOf`: the call in one sentence.
pub fn verdict_of(e: &EventSummary) -> String {
    let who = if e.internal {
        "The emulator".to_owned()
    } else if e.user_type == "AssumedRole" {
        format!("The role session {}", e.user)
    } else {
        e.user.clone()
    };
    let on = e
        .resource
        .as_ref()
        .map(|r| format!(" on {} {}", r.kind, r.name))
        .unwrap_or_default();
    let what = format!("{}{on}", e.name);
    let when = match e.time.as_deref().filter(|t| !t.is_empty()) {
        Some(t) => format!(" at {}", utc(t)),
        None => String::new(),
    };
    match &e.error {
        Some(err) if REFUSED.is_match(err) => {
            format!("{who} called {what}{when}: it was refused ({err}).")
        }
        Some(err) => format!("{who} called {what}{when}: it failed with {err}."),
        None => format!("{who} called {what}{when}: it succeeded."),
    }
}

/// `getEvent`'s answer for an event found.
pub fn event_of(e: &EventRecord) -> Event {
    let r = record_of(e.cloud_trail_event.as_deref());
    let summary = summary_with(e, &r);
    let role = (summary.user_type == "AssumedRole").then(|| {
        summary
            .user
            .split('/')
            .next()
            .unwrap_or_default()
            .to_owned()
    });
    let user_href = match role {
        Some(role) => Some(format!("/iam/roles/{}", encode_uri_component(&role))),
        None if summary.user_type == "IAMUser" && !summary.by_emulator => Some(format!(
            "/iam/users/{}",
            encode_uri_component(&summary.user)
        )),
        None => None,
    };
    let identity = object(&r, "userIdentity");
    Event {
        region: s(&r, "awsRegion").unwrap_or_default().to_owned(),
        access_key_id: identity
            .and_then(|i| s(i, "accessKeyId"))
            .map(str::to_owned)
            .or_else(|| e.access_key_id.clone()),
        principal: identity.and_then(|i| s(i, "arn")).map(str::to_owned),
        user_agent: s(&r, "userAgent").map(str::to_owned),
        source_ip: s(&r, "sourceIPAddress").map(str::to_owned),
        user_href,
        request_parameters: pretty_object(r.get("requestParameters")),
        response_elements: pretty_object(r.get("responseElements")),
        raw: pretty(&Value::Object(r.clone())),
        verdict: verdict_of(&summary),
        checks: checks_of(&summary, &r),
        summary,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn event(record: Value) -> EventRecord {
        EventRecord {
            event_id: Some("id-1".into()),
            event_name: Some("CreateQueue".into()),
            read_only: Some("false".into()),
            event_time_ms: Some(1_796_711_904_096),
            event_source: Some("sqs.amazonaws.com".into()),
            username: Some("emulator".into()),
            cloud_trail_event: Some(record.to_string()),
            ..Default::default()
        }
    }

    #[test]
    fn summarises_an_event() {
        let e = event(json!({
            "userIdentity": { "type": "AssumedRole", "arn": "arn:aws:sts::1:assumed-role/p25-op/ana" },
            "eventSource": "sqs.amazonaws.com",
            "readOnly": false,
            "requestParameters": { "queueUrl": "https://127.0.0.1:9397/000000000000/q1" },
            "userAgent": "aws-sdk-rust/1 os/macos",
        }));
        let s = summary_of(&e);
        assert_eq!(s.user, "p25-op/ana");
        assert_eq!(s.user_type, "AssumedRole");
        assert_eq!(s.service, "SQS");
        assert_eq!(s.time.as_deref(), Some("2026-12-08T06:38:24.096Z"));
        assert!(!s.internal && !s.by_emulator);
        assert_eq!(
            s.resource,
            Some(EventResource {
                kind: "SQS queue".into(),
                name: "q1".into(),
                href: Some("/sqs/q1".into())
            })
        );
        assert_eq!(
            verdict_of(&s),
            "The role session p25-op/ana called CreateQueue on SQS queue q1 at 2026-12-08 06:38:24 UTC: it succeeded."
        );
        let d = event_of(&e);
        assert_eq!(d.user_href.as_deref(), Some("/iam/roles/p25-op"));
        assert_eq!(d.checks[0].text, "The role p25-op, in the session ana.");
        assert_eq!(d.checks.last().map(|c| c.step.as_str()), Some("Where from"));
        assert!(d.raw.starts_with("{\n  \"userIdentity\": {"));
    }

    #[test]
    fn names_the_caller_and_resource() {
        let r = record_of(Some(
            r#"{"userIdentity":{"type":"IAMUser","userName":"emulator"},"userAgent":"aws-sdk-rust/1.0 os/linux","eventSource":"s3.amazonaws.com","errorCode":"AccessDenied","errorMessage":"no","requestParameters":{"bucketName":"b"},"responseElements":{"bucketName":"x"}}"#,
        ));
        let e = EventRecord {
            event_name: Some("CreateBucket".into()),
            cloud_trail_event: None,
            ..Default::default()
        };
        let s = summary_with(&e, &r);
        assert!(s.internal && s.by_emulator);
        assert_eq!(s.resource.as_ref().map(|r| r.name.as_str()), Some("b"));
        assert_eq!(
            verdict_of(&s),
            "The emulator called CreateBucket on S3 bucket b: it was refused (AccessDenied)."
        );
        let own = EventRecord {
            resources: vec![
                (Some("AWS::S3::Bucket".into()), Some(String::new())),
                (
                    Some("AWS::CloudTrail::Trail".into()),
                    Some("arn:aws:cloudtrail:us-east-1:1:trail/t".into()),
                ),
            ],
            ..Default::default()
        };
        let res = resource_of(Some(&own), &Map::new()).unwrap();
        assert_eq!(res.kind, "CloudTrail Trail");
        assert_eq!(res.href.as_deref(), Some("/cloudtrail/trail?name=t"));
        let fnr = record_of(Some(
            r#"{"requestParameters":{"functionName":"arn:aws:lambda:us-east-1:1:function:f"}}"#,
        ));
        assert_eq!(resource_of(None, &fnr).unwrap().name, "f");
        assert_eq!(
            user_of(&Map::new(), None),
            ("unknown".into(), "IAMUser".into())
        );
    }

    #[test]
    fn filters_as_the_history_does() {
        let q = EventsQuery {
            user: "ana".into(),
            read_only: "false".into(),
            errors: "true".into(),
            ..Default::default()
        };
        assert_eq!(lookup_of(&q), Some(("Username".into(), "ana".into())));
        let mut s = summary_of(&event(
            json!({ "userIdentity": { "type": "AssumedRole", "arn": "x:assumed-role/r/ana" } }),
        ));
        assert!(!keep(&s, &q));
        s.error = Some("X".into());
        assert!(keep(&s, &q));
        let all = EventsQuery {
            read_only: "all".into(),
            ..Default::default()
        };
        assert_eq!(lookup_of(&all), None);
    }
}
