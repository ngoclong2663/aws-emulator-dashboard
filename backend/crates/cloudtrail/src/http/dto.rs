//! The checks of `web/src/features/cloudtrail/schemas/cloudtrail-schemas.ts`, with Zod's messages,
//! in the same order. `bucket_rules` and `prefix` are shared with AWS Config's schemas.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, enum_or, list, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{
    BucketPolicyBody, EventsQuery, SelectorsBody, TrailBody, labels::date_millis, policy::Deliverer,
};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static TRAIL_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9][A-Za-z0-9._-]*$"));
static BUCKET_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$"));
static KEY_PREFIX: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9!_.*'()/-]*$"));
static TWO_SYMBOLS: LazyLock<Regex> = LazyLock::new(|| re(r"[._-]{2}|[._-]$"));

const READ_WRITE: &[&str] = &["All", "ReadOnly", "WriteOnly"];
const READ_ONLY_FILTERS: &[&str] = &["all", "true", "false"];
const POLICY_SERVICES: &[&str] = &["cloudtrail", "config"];
const TOO_BIG_128: &str = "Too big: expected string to have <=128 characters";

fn trail_name_rules() -> [Rule<'static>; 4] {
    [
        Rule::Min(3, "At least 3 characters"),
        Rule::Max(128, "At most 128 characters"),
        Rule::Matches(
            &TRAIL_NAME,
            "Letters, numbers, periods, underscores and dashes, starting with a letter or number",
        ),
        Rule::Holds(
            |v| !TWO_SYMBOLS.is_match(v),
            "No two symbols in a row, and no symbol at the end",
        ),
    ]
}

/// `bucketName`.
pub fn bucket_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(3, "Pick a bucket"),
        Rule::Max(63, "At most 63 characters"),
        Rule::Matches(
            &BUCKET_NAME,
            "A bucket name: lowercase letters, numbers, periods and dashes",
        ),
    ]
}

fn prefix_rules() -> [Rule<'static>; 3] {
    [
        Rule::Max(200, "At most 200 characters"),
        Rule::Matches(&KEY_PREFIX, "Letters, numbers and ! _ . * ' ( ) / -"),
        Rule::Holds(
            |v| !v.starts_with('/') && !v.ends_with('/'),
            "No slash at the start or end",
        ),
    ]
}

/// A string with `.default(value)`: the default when absent (its checks don't run).
pub fn text_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    trim: bool,
    rules: &[Rule],
    default: &str,
) -> String {
    if m.get(field).is_none() {
        return default.to_owned();
    }
    text(issues, m, field, trim, rules).unwrap_or_default()
}

/// `keyPrefix` (and Config's `prefix`): trimmed, absent: "".
pub fn prefix(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text_or(issues, m, "prefix", true, &prefix_rules(), "")
}

/// `z.boolean().default(value)`.
pub fn boolean_or(issues: &mut Issues, m: &Map<String, Value>, field: &str, default: bool) -> bool {
    if m.get(field).is_none() {
        return default;
    }
    issues.boolean(m, field).unwrap_or_default()
}

fn trail_name(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(issues, m, "name", true, &trail_name_rules()).unwrap_or_default()
}

pub fn bucket(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(issues, m, "bucket", true, &bucket_rules()).unwrap_or_default()
}

fn stamp(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    let rules = [Rule::Holds(
        |v| v.is_empty() || date_millis(v).is_some(),
        "A date and time",
    )];
    text_or(issues, m, field, true, &rules, "")
}

pub fn events_query(q: &Value) -> Result<EventsQuery, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let short = [Rule::Max(128, TOO_BIG_128)];
    let name = text_or(&mut issues, m, "name", true, &short, "");
    let user = text_or(&mut issues, m, "user", true, &short, "");
    let source = text_or(&mut issues, m, "source", true, &short, "");
    let read_only = enum_or(&mut issues, m, "readOnly", READ_ONLY_FILTERS, "false");
    let errors = enum_or(&mut issues, m, "errors", &["true", "false"], "false");
    let start = stamp(&mut issues, m, "start");
    let end = stamp(&mut issues, m, "end");
    let next = text_or(
        &mut issues,
        m,
        "next",
        false,
        &[Rule::Max(
            4096,
            "Too big: expected string to have <=4096 characters",
        )],
        "",
    );
    issues.finish()?;
    Ok(EventsQuery {
        name,
        user,
        source,
        read_only: read_only.unwrap_or_default(),
        errors: errors.unwrap_or_default(),
        start,
        end,
        next,
    })
}

pub fn event_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = text(
        &mut issues,
        m,
        "id",
        true,
        &[Rule::Min(1, "An event ID"), Rule::Max(128, TOO_BIG_128)],
    );
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

pub fn trail_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let name = trail_name(&mut issues, m);
    issues.finish()?;
    Ok(name)
}

pub fn trail_body(input: Option<&Value>) -> Result<TrailBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = trail_name(&mut issues, m);
    let bucket = bucket(&mut issues, m);
    let prefix = prefix(&mut issues, m);
    let multi_region = boolean_or(&mut issues, m, "multiRegion", true);
    let validation = boolean_or(&mut issues, m, "validation", false);
    let logging = boolean_or(&mut issues, m, "logging", true);
    let update = boolean_or(&mut issues, m, "update", false);
    issues.finish()?;
    Ok(TrailBody {
        name,
        bucket,
        prefix,
        multi_region,
        validation,
        logging,
        update,
    })
}

pub fn logging_body(input: Option<&Value>) -> Result<(String, bool), AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = trail_name(&mut issues, m);
    let on = issues.boolean(m, "on");
    issues.finish()?;
    Ok((name, on.unwrap_or_default()))
}

pub fn selectors_body(input: Option<&Value>) -> Result<SelectorsBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = trail_name(&mut issues, m);
    let read_write = enum_or(&mut issues, m, "readWrite", READ_WRITE, "All");
    let management = boolean_or(&mut issues, m, "management", true);
    let sizes = [Rule::Max(20, "At most 20 buckets")];
    let buckets = list(
        &mut issues,
        m,
        "dataBuckets",
        Some(vec![]),
        &sizes,
        |issues, v| text_of(issues, "dataBuckets", Some(v), true, &bucket_rules()),
    );
    issues.finish()?;
    Ok(SelectorsBody {
        name,
        read_write: read_write.unwrap_or_default(),
        management,
        data_buckets: buckets.unwrap_or_default(),
    })
}

pub fn bucket_policy_body(input: Option<&Value>) -> Result<BucketPolicyBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let bucket = bucket(&mut issues, m);
    let service = issues.one_of(m, "service", POLICY_SERVICES);
    let prefix = prefix(&mut issues, m);
    issues.finish()?;
    Ok(BucketPolicyBody {
        bucket,
        service: service
            .as_deref()
            .and_then(Deliverer::from_name)
            .unwrap_or(Deliverer::CloudTrail),
        prefix,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refusal(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    #[test]
    fn checks_trails_as_zod() {
        let (message, d) = refusal(
            trail_body(Some(
                &json!({ "name": " a_", "bucket": "Bad", "prefix": "/x", "logging": "yes" }),
            ))
            .unwrap_err(),
        );
        assert_eq!(message, "At least 3 characters");
        assert_eq!(
            d,
            json!({ "fields": {
                "name": ["At least 3 characters", "No two symbols in a row, and no symbol at the end"],
                "bucket": ["A bucket name: lowercase letters, numbers, periods and dashes"],
                "prefix": ["No slash at the start or end"],
                "logging": ["Invalid input: expected boolean, received string"],
            } })
        );
        let b = trail_body(Some(&json!({ "name": "my-trail", "bucket": " logs " }))).unwrap();
        assert_eq!(
            (
                b.bucket.as_str(),
                b.prefix.as_str(),
                b.multi_region,
                b.logging,
                b.update
            ),
            ("logs", "", true, true, false)
        );
        let (_, d) = refusal(trail_body(None).unwrap_err());
        assert_eq!(
            d["form"],
            json!(["Invalid input: expected object, received undefined"])
        );
    }

    #[test]
    fn checks_queries_and_lists() {
        let q = events_query(&json!({ "name": " CreateQueue " })).unwrap();
        assert_eq!(
            (q.name.as_str(), q.read_only.as_str(), q.errors.as_str()),
            ("CreateQueue", "false", "false")
        );
        let (_, d) =
            refusal(events_query(&json!({ "readOnly": "x", "start": "soon" })).unwrap_err());
        assert_eq!(
            d,
            json!({ "fields": { "readOnly": ["Invalid option: expected one of \"all\"|\"true\"|\"false\""], "start": ["A date and time"] } })
        );
        let (_, d) = refusal(
            selectors_body(Some(
                &json!({ "name": "abc", "dataBuckets": ["ok-b", "X"], "readWrite": "Both" }),
            ))
            .unwrap_err(),
        );
        assert_eq!(
            d,
            json!({ "fields": {
                "readWrite": ["Invalid option: expected one of \"All\"|\"ReadOnly\"|\"WriteOnly\""],
                "dataBuckets": ["Pick a bucket", "A bucket name: lowercase letters, numbers, periods and dashes"],
            } })
        );
        let (_, d) = refusal(
            bucket_policy_body(Some(&json!({ "bucket": "abc", "service": "s3" }))).unwrap_err(),
        );
        assert_eq!(
            d,
            json!({ "fields": { "service": ["Invalid option: expected one of \"cloudtrail\"|\"config\""] } })
        );
        assert_eq!(event_query(&json!({ "id": " x " })).unwrap(), "x");
    }
}
