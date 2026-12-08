//! The checks of `web/src/features/glue/schemas/glue-schemas.ts`, with Zod's messages, in the
//! same order. `catalog_name_rules` and the helpers below are Athena's too.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::DatabaseBody;

static CATALOG_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_]+$").expect("a valid pattern"));

/// `catalogName`.
pub fn catalog_name_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(1, "Enter a name"),
        Rule::Max(255, "At most 255 characters"),
        Rule::Matches(&CATALOG_NAME, "Letters, numbers and underscores"),
    ]
}

/// A trimmed string with `.default(value)`: the default when absent.
pub fn text_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    rules: &[Rule],
    default: &str,
) -> String {
    if m.get(field).is_none() {
        return default.to_owned();
    }
    text(issues, m, field, true, rules).unwrap_or_default()
}

/// `z.union([z.literal(""), <a trimmed string with checks>]).default("")`: "" when absent or
/// empty; the checks run on any other string (Zod reports the one option that didn't fail on
/// its type), and anything else is Zod's "Invalid input".
pub fn empty_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    rules: &[Rule],
) -> String {
    match m.get(field) {
        None => String::new(),
        Some(Value::String(s)) if s.is_empty() => String::new(),
        Some(v @ Value::String(_)) => {
            text_of(issues, field, Some(v), true, rules).unwrap_or_default()
        }
        Some(_) => {
            issues.fatal(field, "Invalid input");
            String::new()
        }
    }
}

/// `z.boolean().default(value)`.
pub fn boolean_or(issues: &mut Issues, m: &Map<String, Value>, field: &str, default: bool) -> bool {
    if m.get(field).is_none() {
        return default;
    }
    issues.boolean(m, field).unwrap_or_default()
}

/// A check on a whole number (true when fine), with its message.
pub type WholeCheck<'a> = (fn(i64) -> bool, &'a str);

/// `z.number(error).int("A whole number")`, then `checks` (true when fine, with their messages);
/// absent: `default`.
pub fn whole_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    checks: &[WholeCheck],
    default: Option<i64>,
) -> i64 {
    let value = m.get(field);
    if value.is_none()
        && let Some(d) = default
    {
        return d;
    }
    let Some(Value::Number(n)) = value else {
        issues.fatal(field, "Enter a number");
        return 0;
    };
    let whole = n.as_i64().or_else(|| {
        let f = n.as_f64()?;
        (f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0).then_some(f as i64)
    });
    let Some(v) = whole else {
        issues.fatal(field, "A whole number");
        return 0;
    };
    for (ok, message) in checks {
        issues.check(ok(v), field, message);
    }
    v
}

fn catalog_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &catalog_name_rules()).unwrap_or_default()
}

pub fn database_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let name = catalog_name(&mut issues, m, "name");
    issues.finish()?;
    Ok(name)
}

pub fn table_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let database = catalog_name(&mut issues, m, "database");
    let name = catalog_name(&mut issues, m, "name");
    issues.finish()?;
    Ok((database, name))
}

pub fn database_body(input: Option<&Value>) -> Result<DatabaseBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = catalog_name(&mut issues, m, "name");
    let description = text_or(
        &mut issues,
        m,
        "description",
        &[Rule::Max(2048, "At most 2,048 characters")],
        "",
    );
    issues.finish()?;
    Ok(DatabaseBody { name, description })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_names_as_zod() {
        assert_eq!(
            fields(table_query(&json!({ "database": " ", "name": "a-b" })).unwrap_err()),
            json!({
                "database": ["Enter a name", "Letters, numbers and underscores"],
                "name": ["Letters, numbers and underscores"],
            })
        );
        let b = database_body(Some(&json!({ "name": " lake " }))).unwrap();
        assert_eq!((b.name.as_str(), b.description.as_str()), ("lake", ""));
        assert_eq!(
            fields(database_body(Some(&json!({ "name": 1 }))).unwrap_err()),
            json!({ "name": ["Invalid input: expected string, received number"] })
        );
    }
}
