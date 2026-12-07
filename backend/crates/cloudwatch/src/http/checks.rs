//! The pieces of `web/src/features/cloudwatch/schemas/cloudwatch-schemas.ts` that metrics, alarms
//! and log groups share, with Zod's messages. As in Zod 4, a value of the wrong type that has a
//! length (an array where a string goes) still gets the length checks.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::zod::{self, Issues, js_trim, length};

use crate::domain::Dimension;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static NO_COLON: LazyLock<Regex> = LazyLock::new(|| re(r"^[^:]+$"));
static LOG_GROUP: LazyLock<Regex> = LazyLock::new(|| re(r"^[.\-_/#A-Za-z0-9]+$"));

pub const STATS: &[&str] = &["Sum", "Average", "Minimum", "Maximum", "SampleCount"];
pub const PERIODS: &[f64] = &[10.0, 30.0, 60.0, 300.0, 900.0, 3600.0];
/// How far back a graph or a search goes.
pub const RANGES: &[f64] = &[60.0, 180.0, 1440.0];

/// One check of a string, in the schema's order.
pub enum Rule<'a> {
    Min(usize, &'a str),
    Max(usize, &'a str),
    Matches(&'a Regex, &'a str),
    /// A refinement: true when the value is fine.
    Holds(fn(&str) -> bool, &'a str),
}

/// A value's length when it has one: a string's (as JavaScript counts) or an array's.
fn length_of(value: Option<&Value>) -> Option<usize> {
    match value? {
        Value::String(s) => Some(length(s)),
        Value::Array(a) => Some(a.len()),
        _ => None,
    }
}

/// Zod's length checks on a value that failed its type check but has a length.
fn lengths(issues: &mut Issues, field: &str, value: Option<&Value>, rules: &[Rule]) {
    let Some(n) = length_of(value) else {
        return;
    };
    for rule in rules {
        match rule {
            Rule::Min(min, message) if n < *min => issues.add(field, *message),
            Rule::Max(max, message) if n > *max => issues.add(field, *message),
            _ => {}
        }
    }
}

/// `z.string()` (with `.trim()` when `trim`), then its checks; reported under `field`.
pub fn text_of(
    issues: &mut Issues,
    field: &str,
    value: Option<&Value>,
    trim: bool,
    rules: &[Rule],
) -> Option<String> {
    let Some(Value::String(raw)) = value else {
        issues.fatal(field, zod::expected("string", value));
        lengths(issues, field, value, rules);
        return None;
    };
    let s = if trim { js_trim(raw) } else { raw.as_str() };
    for rule in rules {
        let ok = match rule {
            Rule::Min(min, _) => length(s) >= *min,
            Rule::Max(max, _) => length(s) <= *max,
            Rule::Matches(pattern, _) => pattern.is_match(s),
            Rule::Holds(test, _) => test(s),
        };
        if !ok {
            let message = match rule {
                Rule::Min(_, m) | Rule::Max(_, m) | Rule::Matches(_, m) | Rule::Holds(_, m) => *m,
            };
            issues.add(field, message);
        }
    }
    Some(s.to_owned())
}

pub fn text(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    trim: bool,
    rules: &[Rule],
) -> Option<String> {
    text_of(issues, field, m.get(field), trim, rules)
}

/// `.optional()`: None when absent.
pub fn opt_text(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    trim: bool,
    rules: &[Rule],
) -> Option<String> {
    m.get(field)?;
    text(issues, m, field, trim, rules)
}

/// `namespace`: trimmed, 1 to 255 characters, no colons.
pub fn namespace_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(1, "Enter a namespace"),
        Rule::Max(255, "At most 255 characters"),
        Rule::Matches(&NO_COLON, "No colons"),
    ]
}

pub fn namespace(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    text(issues, m, field, true, &namespace_rules())
}

pub const METRIC_NAME: &[Rule] = &[
    Rule::Min(1, "Enter a metric name"),
    Rule::Max(255, "At most 255 characters"),
];

pub fn metric_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    text(issues, m, field, true, METRIC_NAME)
}

pub fn log_group_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(1, "Enter a log group name"),
        Rule::Max(512, "At most 512 characters"),
        Rule::Matches(&LOG_GROUP, "Letters, digits and . - _ / #"),
    ]
}

/// `logGroup`: trimmed, 1 to 512 characters of letters, digits and . - _ / #.
pub fn log_group(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    text(issues, m, field, true, &log_group_rules())
}

/// `z.array(item)` with `.min()`/`.max()`; None (and an issue) when it isn't a list or is too
/// long. Absent: `default`.
pub fn list<T>(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    default: Option<Vec<T>>,
    sizes: &[Rule],
    mut item: impl FnMut(&mut Issues, &Value) -> Option<T>,
) -> Option<Vec<T>> {
    let value = m.get(field);
    let items = match value {
        None if default.is_some() => return default,
        Some(Value::Array(items)) => items,
        _ => {
            issues.fatal(field, zod::expected("array", value));
            lengths(issues, field, value, sizes);
            return None;
        }
    };
    // Zod checks a list's maximum before its items: a list too long gets that one issue, which
    // stops the checks around it.
    let too_long = sizes.iter().find_map(|rule| match rule {
        Rule::Max(max, message) if items.len() > *max => Some(*message),
        _ => None,
    });
    if let Some(message) = too_long {
        issues.fatal(field, message);
        return None;
    }
    let found = items.iter().filter_map(|v| item(issues, v)).collect();
    lengths(issues, field, value, sizes);
    Some(found)
}

/// `dimensions`: up to 30 of `{ name, value }`, trimmed; absent: none.
pub fn dimensions(issues: &mut Issues, m: &Map<String, Value>) -> Vec<Dimension> {
    let sizes = [Rule::Max(30, "At most 30 dimensions")];
    let found = list(
        issues,
        m,
        "dimensions",
        Some(vec![]),
        &sizes,
        |issues, v| {
            let Value::Object(d) = v else {
                issues.fatal("dimensions", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let name = text(
                &mut inner,
                d,
                "name",
                true,
                &[
                    Rule::Min(1, "Enter a dimension name"),
                    Rule::Max(255, "At most 255 characters"),
                ],
            );
            let value = text(
                &mut inner,
                d,
                "value",
                true,
                &[
                    Rule::Min(1, "Enter a value"),
                    Rule::Max(1024, "At most 1,024 characters"),
                ],
            );
            issues.nest("dimensions", inner);
            Some(Dimension {
                name: name.unwrap_or_default(),
                value: value.unwrap_or_default(),
            })
        },
    );
    found.unwrap_or_default()
}

/// `z.number()`, with Zod's message or `message` for a value that isn't a number.
pub fn number(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    message: Option<&str>,
) -> Option<f64> {
    match m.get(field) {
        Some(Value::Number(n)) => n.as_f64(),
        other => {
            let message = message.map_or_else(|| zod::expected("number", other), str::to_owned);
            issues.fatal(field, message);
            None
        }
    }
}

/// `oneOf(allowed, message)`: a number from the list; absent: `default`.
pub fn one_of_number(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    allowed: &[f64],
    message: &str,
    default: Option<f64>,
) -> Option<f64> {
    if m.get(field).is_none()
        && let Some(d) = default
    {
        return Some(d);
    }
    let n = number(issues, m, field, Some(message))?;
    issues.check(allowed.contains(&n), field, message);
    Some(n)
}

/// `minutes`: 60, 180 or 1440; absent: 60.
pub fn minutes(issues: &mut Issues, m: &Map<String, Value>) -> i64 {
    let message = "One of 60, 180 or 1440 minutes";
    one_of_number(issues, m, "minutes", RANGES, message, Some(60.0)).unwrap_or(60.0) as i64
}

/// `z.number().int().min(1).max(100)`.
pub fn int_between(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    min: (i64, &str),
    max: (i64, &str),
) -> Option<i64> {
    let n = issues.int(m, field)?;
    issues.check(n >= min.0, field, min.1);
    issues.check(n <= max.0, field, max.1);
    Some(n)
}

/// `z.enum(options)`, or `default` when absent.
pub fn enum_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    options: &[&str],
    default: &str,
) -> Option<String> {
    if m.get(field).is_none() {
        return Some(default.to_owned());
    }
    issues.one_of(m, field, options)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(issues: Issues) -> Value {
        let e = issues.finish().unwrap_err();
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_strings_as_zod() {
        let input = json!({ "a": "  ", "b": [], "c": 5, "d": "x:y" });
        let m = input.as_object().unwrap();
        let mut issues = Issues::default();
        assert_eq!(namespace(&mut issues, m, "a").as_deref(), Some(""));
        assert_eq!(namespace(&mut issues, m, "b"), None);
        assert_eq!(namespace(&mut issues, m, "c"), None);
        assert_eq!(namespace(&mut issues, m, "d").as_deref(), Some("x:y"));
        assert_eq!(
            fields(issues),
            json!({
                "a": ["Enter a namespace", "No colons"],
                "b": ["Invalid input: expected string, received array", "Enter a namespace"],
                "c": ["Invalid input: expected string, received number"],
                "d": ["No colons"],
            })
        );
    }

    #[test]
    fn checks_lists_and_numbers() {
        let input = json!({ "dimensions": [{ "name": " ", "value": "v" }, 3], "period": 7, "minutes": "x" });
        let m = input.as_object().unwrap();
        let mut issues = Issues::default();
        let dims = dimensions(&mut issues, m);
        assert_eq!(dims.len(), 1);
        let p = one_of_number(&mut issues, m, "period", PERIODS, "P", Some(60.0));
        assert_eq!(p, Some(7.0));
        minutes(&mut issues, m);
        assert!(issues.aborted());
        assert_eq!(
            fields(issues),
            json!({
                "dimensions": ["Enter a dimension name", "Invalid input: expected object, received number"],
                "period": ["P"],
                "minutes": ["One of 60, 180 or 1440 minutes"],
            })
        );
    }
}
