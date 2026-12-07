//! The CloudWatch checks of `web/src/features/cloudwatch/schemas/cloudwatch-schemas.ts`, with the
//! same messages, in the same order.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use super::checks::{
    PERIODS, Rule, STATS, dimensions, enum_or, int_between, list, metric_name, minutes, namespace,
    namespace_rules, number, one_of_number, opt_text, text, text_of,
};
use crate::domain::{AlarmInput, Datum, MetricDataInput, MetricQuery, StateChange};

static SNS_ARN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^arn:aws[A-Za-z0-9_-]*:sns:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_-]{1,256}(\.fifo)?$")
        .expect("a valid pattern")
});

const COMPARISONS: &[&str] = &[
    "GreaterThanThreshold",
    "GreaterThanOrEqualToThreshold",
    "LessThanThreshold",
    "LessThanOrEqualToThreshold",
];
const MISSING: &[&str] = &["missing", "notBreaching", "breaching", "ignore"];
const UNITS: &[&str] = &[
    "None",
    "Count",
    "Percent",
    "Seconds",
    "Milliseconds",
    "Bytes",
];
const STATES: &[&str] = &["OK", "ALARM", "INSUFFICIENT_DATA"];
const PERIOD: &str = "One of 10, 30, 60, 300, 900 or 3600 seconds";

const ALARM_NAME: &[Rule] = &[
    Rule::Min(1, "Enter an alarm name"),
    Rule::Max(255, "At most 255 characters"),
];

fn alarm_name(issues: &mut Issues, m: &Map<String, Value>) -> Option<String> {
    text(issues, m, "name", true, ALARM_NAME)
}

/// `metricsQuerySchema`: an optional namespace.
pub fn metrics_query(query: &Value) -> Result<Option<String>, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let found = opt_text(&mut issues, m, "namespace", true, &namespace_rules());
    issues.finish()?;
    Ok(found)
}

pub fn metric_data(body: Option<&Value>) -> Result<MetricDataInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let ns = namespace(&mut issues, m, "namespace");
    let name = metric_name(&mut issues, m, "name");
    let dims = dimensions(&mut issues, m);
    let stat = enum_or(&mut issues, m, "stat", STATS, "Average");
    let period = one_of_number(&mut issues, m, "period", PERIODS, PERIOD, Some(60.0));
    let minutes = minutes(&mut issues, m);
    issues.finish()?;
    Ok(MetricDataInput {
        metric: MetricQuery {
            namespace: ns.unwrap_or_default(),
            name: name.unwrap_or_default(),
            dimensions: dims,
            stat: stat.unwrap_or_default(),
            period: period.unwrap_or(60.0) as i32,
        },
        minutes,
    })
}

/// Test values go to your own namespaces only: AWS/… belongs to the services.
pub fn put_metric(body: Option<&Value>) -> Result<Datum, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let [min, max, colons] = namespace_rules();
    let own = Rule::Holds(
        |n| !n.starts_with("AWS/"),
        "AWS/ namespaces belong to AWS services",
    );
    let ns = text(&mut issues, m, "namespace", true, &[min, max, colons, own]);
    let name = metric_name(&mut issues, m, "name");
    let dims = dimensions(&mut issues, m);
    let value = number(&mut issues, m, "value", Some("Enter a number"));
    let unit = match m.get("unit") {
        None => None,
        Some(_) => issues.one_of(m, "unit", UNITS),
    };
    issues.finish()?;
    Ok(Datum {
        namespace: ns.unwrap_or_default(),
        name: name.unwrap_or_default(),
        dimensions: dims,
        value: value.unwrap_or_default(),
        unit,
    })
}

/// `alarmQuerySchema`.
pub fn alarm_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let name = alarm_name(&mut issues, m);
    issues.finish()?;
    Ok(name.unwrap_or_default())
}

pub fn alarm_state(body: Option<&Value>) -> Result<StateChange, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = alarm_name(&mut issues, m);
    let state = issues.one_of(m, "state", STATES);
    let reason = text(
        &mut issues,
        m,
        "reason",
        true,
        &[
            Rule::Min(1, "Enter a reason"),
            Rule::Max(1023, "At most 1,023 characters"),
        ],
    );
    issues.finish()?;
    Ok(StateChange {
        name: name.unwrap_or_default(),
        state: state.unwrap_or_default(),
        reason: reason.unwrap_or_default(),
    })
}

fn actions(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Vec<String> {
    let sizes = [Rule::Max(5, "At most 5 actions")];
    let rules = [Rule::Matches(&SNS_ARN, "An SNS topic ARN")];
    list(issues, m, field, Some(vec![]), &sizes, |issues, v| {
        text_of(issues, field, Some(v), false, &rules)
    })
    .unwrap_or_default()
}

/// `alarmSchema`: its fields, then (without a type error) at most as many datapoints as periods.
pub fn alarm(body: Option<&Value>) -> Result<AlarmInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = alarm_name(&mut issues, m);
    let description = match m.get("description") {
        None => Some(String::new()),
        Some(_) => text(
            &mut issues,
            m,
            "description",
            true,
            &[Rule::Max(1024, "At most 1,024 characters")],
        ),
    };
    let ns = namespace(&mut issues, m, "namespace");
    let metric = metric_name(&mut issues, m, "metricName");
    let dims = dimensions(&mut issues, m);
    let stat = issues.one_of(m, "stat", STATS);
    let period = one_of_number(&mut issues, m, "period", PERIODS, PERIOD, None);
    let comparison = issues.one_of(m, "comparison", COMPARISONS);
    let threshold = number(&mut issues, m, "threshold", Some("Enter a number"));
    let periods = int_between(
        &mut issues,
        m,
        "evaluationPeriods",
        (1, "At least 1"),
        (100, "At most 100"),
    );
    let datapoints = int_between(
        &mut issues,
        m,
        "datapointsToAlarm",
        (1, "At least 1"),
        (100, "At most 100"),
    );
    let treat_missing = enum_or(&mut issues, m, "treatMissing", MISSING, "missing");
    let alarm_actions = actions(&mut issues, m, "alarmActions");
    let ok_actions = actions(&mut issues, m, "okActions");
    if !issues.aborted()
        && let (Some(d), Some(n)) = (datapoints, periods)
        && d > n
    {
        issues.add("datapointsToAlarm", "At most the number of periods");
    }
    issues.finish()?;
    Ok(AlarmInput {
        name: name.unwrap_or_default(),
        description: description.unwrap_or_default(),
        namespace: ns.unwrap_or_default(),
        metric_name: metric.unwrap_or_default(),
        dimensions: dims,
        stat: stat.unwrap_or_default(),
        period: period.unwrap_or_default() as i32,
        comparison: comparison.unwrap_or_default(),
        threshold: threshold.unwrap_or_default(),
        evaluation_periods: periods.unwrap_or_default() as i32,
        datapoints_to_alarm: datapoints.unwrap_or_default() as i32,
        treat_missing: treat_missing.unwrap_or_default(),
        alarm_actions,
        ok_actions,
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
    fn refuses_a_bad_alarm() {
        let body = json!({
            "name": " a ", "namespace": "N", "metricName": "M", "stat": "Sum", "period": 60,
            "comparison": "GreaterThanThreshold", "threshold": 1, "evaluationPeriods": 2,
            "datapointsToAlarm": 3, "alarmActions": ["nope"]
        });
        let (message, d) = refusal(alarm(Some(&body)).unwrap_err());
        assert_eq!(message, "An SNS topic ARN");
        assert_eq!(
            d,
            json!({ "fields": {
                "alarmActions": ["An SNS topic ARN"],
                "datapointsToAlarm": ["At most the number of periods"],
            } })
        );
        let ok = json!({
            "name": " a ", "namespace": "N", "metricName": "M", "stat": "Sum", "period": 60.0,
            "comparison": "GreaterThanThreshold", "threshold": 1.5, "evaluationPeriods": 2,
            "datapointsToAlarm": 2, "okActions": ["arn:aws:sns:us-east-1:000000000000:t"]
        });
        let a = alarm(Some(&ok)).unwrap();
        assert_eq!(
            (a.name.as_str(), a.period, a.treat_missing.as_str()),
            ("a", 60, "missing")
        );
    }

    #[test]
    fn keeps_aws_namespaces_out() {
        let body = json!({ "namespace": "AWS/SQS", "name": "x", "value": "1" });
        let (_, d) = refusal(put_metric(Some(&body)).unwrap_err());
        assert_eq!(
            d,
            json!({ "fields": {
                "namespace": ["AWS/ namespaces belong to AWS services"],
                "value": ["Enter a number"],
            } })
        );
    }
}
