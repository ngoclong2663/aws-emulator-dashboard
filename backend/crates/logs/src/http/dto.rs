//! The CloudWatch Logs checks of `web/src/features/cloudwatch/schemas/cloudwatch-schemas.ts`, with
//! the same messages, in the same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{
    Rule, list, log_group, log_group_rules, metric_name, minutes, namespace, number, one_of_number,
    text, text_of,
};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{InsightsInput, MetricFilterInput, RetentionInput, SearchInput};

static FILTER_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[^:*]+$").expect("a valid pattern"));

const RETENTION_DAYS: &[f64] = &[
    1.0, 3.0, 5.0, 7.0, 14.0, 30.0, 60.0, 90.0, 120.0, 150.0, 180.0, 365.0, 400.0, 545.0, 731.0,
    1096.0, 1827.0, 2192.0, 2557.0, 2922.0, 3288.0, 3653.0,
];
const PATTERN: &[Rule] = &[Rule::Max(1024, "At most 1,024 characters")];

/// `logGroupQuerySchema`.
pub fn group_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let name = log_group(&mut issues, m, "name");
    issues.finish()?;
    Ok(name.unwrap_or_default())
}

/// `logEventsQuerySchema`: the group and the stream.
pub fn events_query(query: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let group = log_group(&mut issues, m, "group");
    let stream = text(
        &mut issues,
        m,
        "stream",
        false,
        &[
            Rule::Min(1, "Enter a stream"),
            Rule::Max(512, "At most 512 characters"),
        ],
    );
    issues.finish()?;
    Ok((group.unwrap_or_default(), stream.unwrap_or_default()))
}

pub fn search(body: Option<&Value>) -> Result<SearchInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = log_group(&mut issues, m, "group");
    let pattern = match m.get("pattern") {
        None => Some(String::new()),
        Some(_) => text(&mut issues, m, "pattern", false, PATTERN),
    };
    let minutes = minutes(&mut issues, m);
    issues.finish()?;
    Ok(SearchInput {
        group: group.unwrap_or_default(),
        pattern: pattern.unwrap_or_default(),
        minutes,
    })
}

pub fn insights(body: Option<&Value>) -> Result<InsightsInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let sizes = [
        Rule::Min(1, "Choose a log group"),
        Rule::Max(10, "At most 10 log groups"),
    ];
    let rules = log_group_rules();
    let groups = list(&mut issues, m, "groups", None, &sizes, |issues, v| {
        text_of(issues, "groups", Some(v), true, &rules)
    });
    let query = text(
        &mut issues,
        m,
        "query",
        true,
        &[
            Rule::Min(1, "Enter a query"),
            Rule::Max(10000, "At most 10,000 characters"),
        ],
    );
    let minutes = minutes(&mut issues, m);
    issues.finish()?;
    Ok(InsightsInput {
        groups: groups.unwrap_or_default(),
        query: query.unwrap_or_default(),
        minutes,
    })
}

fn filter_name(issues: &mut Issues, m: &Map<String, Value>) -> Option<String> {
    text(
        issues,
        m,
        "name",
        true,
        &[
            Rule::Min(1, "Enter a filter name"),
            Rule::Max(512, "At most 512 characters"),
            Rule::Matches(&FILTER_NAME, "No colons or asterisks"),
        ],
    )
}

pub fn metric_filter(body: Option<&Value>) -> Result<MetricFilterInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = log_group(&mut issues, m, "group");
    let name = filter_name(&mut issues, m);
    let pattern = text(&mut issues, m, "pattern", false, PATTERN);
    let ns = namespace(&mut issues, m, "namespace");
    let metric = metric_name(&mut issues, m, "metricName");
    let value = text(
        &mut issues,
        m,
        "value",
        true,
        &[
            Rule::Min(1, "Enter a value, such as 1"),
            Rule::Max(100, "At most 100 characters"),
        ],
    );
    let default_value = match m.get("defaultValue") {
        None => None,
        Some(_) => number(&mut issues, m, "defaultValue", None),
    };
    issues.finish()?;
    Ok(MetricFilterInput {
        group: group.unwrap_or_default(),
        name: name.unwrap_or_default(),
        pattern: pattern.unwrap_or_default(),
        namespace: ns.unwrap_or_default(),
        metric_name: metric.unwrap_or_default(),
        value: value.unwrap_or_default(),
        default_value,
    })
}

/// `metricFilterDeleteSchema`: the group and the filter's name (not trimmed).
pub fn metric_filter_query(query: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let group = log_group(&mut issues, m, "group");
    let name = text(
        &mut issues,
        m,
        "name",
        false,
        &[
            Rule::Min(1, "Enter a filter name"),
            Rule::Max(512, "At most 512 characters"),
        ],
    );
    issues.finish()?;
    Ok((group.unwrap_or_default(), name.unwrap_or_default()))
}

pub fn retention(body: Option<&Value>) -> Result<RetentionInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = log_group(&mut issues, m, "group");
    let message = "Not a retention CloudWatch Logs offers";
    let days = match m.get("days") {
        Some(Value::Null) => None,
        _ => one_of_number(&mut issues, m, "days", RETENTION_DAYS, message, None),
    };
    issues.finish()?;
    Ok(RetentionInput {
        group: group.unwrap_or_default(),
        days: days.map(|d| d as i32),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_insights_and_retention() {
        let body = json!({ "groups": ["/ok", "bad name"], "query": " ", "minutes": 61 });
        assert_eq!(
            fields(insights(Some(&body)).unwrap_err()),
            json!({
                "groups": ["Letters, digits and . - _ / #"],
                "query": ["Enter a query"],
                "minutes": ["One of 60, 180 or 1440 minutes"],
            })
        );
        let empty = json!({ "groups": [], "query": "fields @message" });
        assert_eq!(
            fields(insights(Some(&empty)).unwrap_err()),
            json!({ "groups": ["Choose a log group"] })
        );
        let forever = json!({ "group": " /a ", "days": null });
        let r = retention(Some(&forever)).unwrap();
        assert_eq!((r.group.as_str(), r.days), ("/a", None));
        let missing = json!({ "group": "/a" });
        assert_eq!(
            fields(retention(Some(&missing)).unwrap_err()),
            json!({ "days": ["Not a retention CloudWatch Logs offers"] })
        );
    }
}
