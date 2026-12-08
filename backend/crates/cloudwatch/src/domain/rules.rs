//! Pure rules: names in a composite rule, what an action is, comparisons, and numbers as
//! JavaScript writes them.

use std::sync::LazyLock;

use regex::Regex;
use shared::zod::js_trim;

use super::{ActionKind, Alarm, AlarmKind, AlarmState, Dimension};

/// A namespace's metrics are listed up to this many; the emulator keeps at most 20,000 in all.
pub const METRICS_MAX: usize = 500;
pub const HISTORY_MAX: i32 = 20;

static CHILD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?-u:\b)(?:ALARM|OK|INSUFFICIENT_DATA)\s*\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)"#,
    )
    .expect("a valid pattern")
});

/// The alarms a composite rule names: ALARM("a"), OK(b) or an alarm's ARN; each once, in order.
pub fn children_of(rule: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in CHILD.captures_iter(rule) {
        let found = c.get(1).or(c.get(2)).or(c.get(3));
        let name = js_trim(found.map(|m| m.as_str()).unwrap_or_default());
        let name = match name.find(":alarm:") {
            Some(i) => &name[i + 7..],
            None => name,
        };
        if !out.iter().any(|n| n == name) {
            out.push(name.to_owned());
        }
    }
    out
}

pub fn action_kind(arn: &str) -> ActionKind {
    if arn.starts_with("arn:aws:automate:") {
        return ActionKind::Ec2;
    }
    match arn.split(':').nth(2).unwrap_or_default() {
        "sns" => ActionKind::Sns,
        "autoscaling" => ActionKind::Autoscaling,
        "lambda" => ActionKind::Lambda,
        _ => ActionKind::Other,
    }
}

/// The last part of an ARN.
pub fn last_part(arn: &str) -> String {
    arn.rsplit(':').next().unwrap_or(arn).to_owned()
}

/// A comparison operator in words.
pub fn compare_text(op: &str) -> Option<&'static str> {
    Some(match op {
        "GreaterThanThreshold" => "greater than",
        "GreaterThanOrEqualToThreshold" => "greater than or equal to",
        "LessThanThreshold" => "less than",
        "LessThanOrEqualToThreshold" => "less than or equal to",
        _ => return None,
    })
}

/// Whether a value crosses the threshold; false for an operator not listed.
pub fn breaches(op: &str, v: f64, t: f64) -> bool {
    match op {
        "GreaterThanThreshold" => v > t,
        "GreaterThanOrEqualToThreshold" => v >= t,
        "LessThanThreshold" => v < t,
        "LessThanOrEqualToThreshold" => v <= t,
        _ => false,
    }
}

pub fn stat_text(stat: &str) -> &str {
    match stat {
        "Sum" => "sum",
        "Average" => "average",
        "Minimum" => "minimum",
        "Maximum" => "maximum",
        "SampleCount" => "sample count",
        other => other,
    }
}

/// How many periods the window shows: the evaluation periods and ten before, at least 15.
pub fn window_periods(evaluation_periods: Option<i32>) -> i64 {
    (i64::from(evaluation_periods.unwrap_or(1)) + 10).max(15)
}

/// A number as JavaScript's `String(n)` writes it.
pub fn js_text(n: f64) -> String {
    if n == 0.0 {
        return "0".to_owned();
    }
    if !n.is_finite() {
        return if n.is_nan() {
            "NaN".to_owned()
        } else if n > 0.0 {
            "Infinity".to_owned()
        } else {
            "-Infinity".to_owned()
        };
    }
    let abs = n.abs();
    if (1e-6..1e21).contains(&abs) {
        return format!("{n}");
    }
    // Exponent form: 1e-7, 1.5e+21.
    let text = format!("{n:e}");
    match text.split_once('e') {
        Some((mantissa, exp)) if !exp.starts_with('-') => format!("{mantissa}e+{exp}"),
        _ => text,
    }
}

/// Dimensions by name, as the console lists them (a stable sort).
pub fn sorted(mut dimensions: Vec<Dimension>) -> Vec<Dimension> {
    dimensions.sort_by(|a, b| a.name.cmp(&b.name));
    dimensions
}

/// A metric's identity: namespace, name and dimensions.
pub fn metric_key(namespace: &str, name: &str, dimensions: &[Dimension]) -> String {
    let dims: Vec<String> = dimensions
        .iter()
        .map(|d| format!("{}={}", d.name, d.value))
        .collect();
    format!("{namespace}\u{0}{name}\u{0}{}", dims.join(","))
}

/// A comparison operator as a symbol.
pub fn compare_symbol(op: &str) -> Option<&'static str> {
    Some(match op {
        "GreaterThanThreshold" => ">",
        "GreaterThanOrEqualToThreshold" => ">=",
        "LessThanThreshold" => "<",
        "LessThanOrEqualToThreshold" => "<=",
        _ => return None,
    })
}

/// A state as the console names it.
pub fn state_text(state: AlarmState) -> &'static str {
    match state {
        AlarmState::Alarm => "In alarm",
        AlarmState::Ok => "OK",
        AlarmState::InsufficientData => "Insufficient data",
    }
}

/// "Env=prod, App=web".
pub fn dimensions_text(dimensions: &[Dimension]) -> String {
    let parts: Vec<String> = dimensions
        .iter()
        .map(|d| format!("{}={}", d.name, d.value))
        .collect();
    parts.join(", ")
}

/// "10 s", "1 min", "1.5 min", "1 h".
pub fn period_text(seconds: i32) -> String {
    let s = f64::from(seconds);
    if seconds < 60 {
        format!("{} s", js_text(s))
    } else if seconds < 3600 {
        format!("{} min", js_text(s / 60.0))
    } else {
        format!("{} h", js_text(s / 3600.0))
    }
}

/// "Sum of Orders > 10 for 2 of 3 periods of 1 min", the composite rule, or "Metric math"; as
/// `conditionText` in `web/src/features/cloudwatch/lib/cloudwatch.ts`.
pub fn condition_text(a: &Alarm) -> String {
    if a.kind == AlarmKind::Composite {
        return a.rule.clone().unwrap_or_default();
    }
    let Some(m) = &a.metric else {
        return "Metric math".to_owned();
    };
    let n = a.evaluation_periods.unwrap_or(1);
    let d = a.datapoints_to_alarm.unwrap_or(n);
    let comparison = a.comparison.as_deref();
    let symbol = comparison
        .and_then(compare_symbol)
        .or(comparison)
        .unwrap_or("null");
    let threshold = a.threshold.map_or_else(|| "null".to_owned(), js_text);
    format!(
        "{} of {} {symbol} {threshold} for {d} of {n} period{} of {}",
        m.stat,
        m.name,
        if n == 1 { "" } else { "s" },
        period_text(m.period)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_children_of_a_rule() {
        let rule = r#"ALARM("a b") AND (ALARM(c) OR OK('d')) AND NOT INSUFFICIENT_DATA( arn:aws:cloudwatch:us-east-1:1:alarm:e ) OR ALARM(c)"#;
        assert_eq!(children_of(rule), ["a b", "c", "d", "e"]);
        assert!(children_of("TRUE").is_empty());
        assert!(children_of("XALARM(a)").is_empty());
    }

    #[test]
    fn names_actions() {
        assert_eq!(action_kind("arn:aws:sns:us-east-1:1:t"), ActionKind::Sns);
        assert_eq!(
            action_kind("arn:aws:automate:us-east-1:ec2:stop"),
            ActionKind::Ec2
        );
        assert_eq!(
            action_kind("arn:aws:lambda:x:1:function:f"),
            ActionKind::Lambda
        );
        assert_eq!(action_kind("nothing"), ActionKind::Other);
        assert_eq!(last_part("arn:aws:sns:us-east-1:1:t"), "t");
        assert_eq!(last_part("plain"), "plain");
    }

    #[test]
    fn compares_and_counts() {
        assert!(breaches("GreaterThanThreshold", 2.0, 1.0));
        assert!(!breaches("GreaterThanThreshold", 1.0, 1.0));
        assert!(breaches("LessThanOrEqualToThreshold", 1.0, 1.0));
        assert!(!breaches("Other", 1.0, 1.0));
        assert_eq!(window_periods(None), 15);
        assert_eq!(window_periods(Some(9)), 19);
    }

    #[test]
    fn writes_numbers_as_javascript() {
        assert_eq!(js_text(1.0), "1");
        assert_eq!(js_text(-0.0), "0");
        assert_eq!(js_text(0.5), "0.5");
        assert_eq!(js_text(100.25), "100.25");
        assert_eq!(js_text(1e-7), "1e-7");
        assert_eq!(js_text(1.5e21), "1.5e+21");
        assert_eq!(js_text(123456789012.0), "123456789012");
    }

    #[test]
    fn writes_a_condition() {
        assert_eq!(period_text(10), "10 s");
        assert_eq!(period_text(90), "1.5 min");
        assert_eq!(period_text(3600), "1 h");
        assert_eq!(
            state_text(AlarmState::InsufficientData),
            "Insufficient data"
        );
        let d = |n: &str, v: &str| Dimension {
            name: n.into(),
            value: v.into(),
        };
        assert_eq!(dimensions_text(&[d("A", "1"), d("B", "2")]), "A=1, B=2");
        let mut a = Alarm {
            name: "a".into(),
            arn: String::new(),
            kind: AlarmKind::Metric,
            state: AlarmState::Ok,
            reason: String::new(),
            updated_at: None,
            metric: Some(super::super::AlarmMetric {
                namespace: "N".into(),
                name: "Orders".into(),
                dimensions: vec![],
                stat: "Sum".into(),
                period: 60,
            }),
            comparison: Some("GreaterThanThreshold".into()),
            threshold: Some(10.5),
            evaluation_periods: Some(3),
            datapoints_to_alarm: Some(2),
            treat_missing: None,
            rule: None,
            actions_enabled: true,
            alarm_actions: vec![],
            ok_actions: vec![],
            insufficient_actions: vec![],
        };
        assert_eq!(
            condition_text(&a),
            "Sum of Orders > 10.5 for 2 of 3 periods of 1 min"
        );
        a.evaluation_periods = Some(1);
        a.datapoints_to_alarm = None;
        a.comparison = None;
        a.threshold = None;
        assert_eq!(
            condition_text(&a),
            "Sum of Orders null null for 1 of 1 period of 1 min"
        );
        a.metric = None;
        assert_eq!(condition_text(&a), "Metric math");
        a.kind = AlarmKind::Composite;
        a.rule = Some("ALARM(x)".into());
        assert_eq!(condition_text(&a), "ALARM(x)");
    }
}
