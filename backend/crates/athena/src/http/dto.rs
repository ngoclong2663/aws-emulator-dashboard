//! The checks of `web/src/features/athena/schemas/athena-schemas.ts`, with Zod's messages, in the
//! same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, text};
use glue::http::dto::{boolean_or, catalog_name_rules, empty_or, text_or, whole_or};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{PartitionsBody, QueryBody, SavedBody, WorkgroupBody};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static WORKGROUP_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9._-]+$"));
static OUTPUT_LOCATION: LazyLock<Regex> =
    LazyLock::new(|| re(r"^s3://[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](/[A-Za-z0-9!_.*'()/=-]*)?$"));
static QUERY_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9-]{1,128}$"));

const NEXT_TOO_BIG: &str = "Too big: expected string to have <=2048 characters";

fn workgroup_rules() -> [Rule<'static>; 3] {
    [
        Rule::Min(1, "Enter a name"),
        Rule::Max(128, "At most 128 characters"),
        Rule::Matches(
            &WORKGROUP_NAME,
            "Letters, numbers, periods, underscores and dashes",
        ),
    ]
}

fn output_rules() -> [Rule<'static>; 1] {
    [Rule::Matches(
        &OUTPUT_LOCATION,
        "An S3 folder such as s3://my-bucket/results/",
    )]
}

fn sql_rules() -> [Rule<'static>; 2] {
    [
        Rule::Min(1, "Enter a query"),
        Rule::Max(262_144, "At most 256 KB of SQL"),
    ]
}

fn catalog_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &catalog_name_rules()).unwrap_or_default()
}

fn workgroup_or_primary(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text_or(issues, m, field, &workgroup_rules(), "primary")
}

/// `next`: an untrimmed string of at most 2,048 characters, absent: "".
fn next(issues: &mut Issues, m: &Map<String, Value>) -> String {
    if m.get("next").is_none() {
        return String::new();
    }
    text(issues, m, "next", false, &[Rule::Max(2048, NEXT_TOO_BIG)]).unwrap_or_default()
}

fn query_id(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "id",
        true,
        &[Rule::Matches(&QUERY_ID, "A query execution ID")],
    )
    .unwrap_or_default()
}

pub fn query_body(input: Option<&Value>) -> Result<QueryBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let sql = text(&mut issues, m, "sql", true, &sql_rules()).unwrap_or_default();
    let database = empty_or(&mut issues, m, "database", &catalog_name_rules());
    let workgroup = workgroup_or_primary(&mut issues, m, "workgroup");
    let output_location = empty_or(&mut issues, m, "outputLocation", &output_rules());
    issues.finish()?;
    Ok(QueryBody {
        sql,
        database,
        workgroup,
        output_location,
    })
}

pub fn queries_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let workgroup = empty_or(&mut issues, m, "workgroup", &workgroup_rules());
    let next = next(&mut issues, m);
    issues.finish()?;
    Ok((workgroup, next))
}

pub fn query_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = query_id(&mut issues, m);
    let next = next(&mut issues, m);
    issues.finish()?;
    Ok((id, next))
}

pub fn stop_body(input: Option<&Value>) -> Result<String, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = query_id(&mut issues, m);
    issues.finish()?;
    Ok(id)
}

pub fn workgroup_body(input: Option<&Value>) -> Result<WorkgroupBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = text(&mut issues, m, "name", true, &workgroup_rules()).unwrap_or_default();
    let description = text_or(
        &mut issues,
        m,
        "description",
        &[Rule::Max(1024, "At most 1,024 characters")],
        "",
    );
    let output_location = empty_or(&mut issues, m, "outputLocation", &output_rules());
    let enforce = boolean_or(&mut issues, m, "enforce", false);
    let cutoff_mb = whole_or(
        &mut issues,
        m,
        "cutoffMb",
        &[
            (|v| v >= 0, "0 or more"),
            (|v| v <= 1_048_576, "At most 1,048,576 MB"),
            (|v| v == 0 || v >= 10, "At least 10 MB, or 0 for no limit"),
        ],
        Some(0),
    );
    let update = boolean_or(&mut issues, m, "update", false);
    issues.finish()?;
    Ok(WorkgroupBody {
        name,
        description,
        output_location,
        enforce,
        cutoff_mb,
        update,
    })
}

pub fn workgroup_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let name = text(&mut issues, m, "name", true, &workgroup_rules()).unwrap_or_default();
    issues.finish()?;
    Ok(name)
}

pub fn saved_body(input: Option<&Value>) -> Result<SavedBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[
            Rule::Min(1, "Enter a name"),
            Rule::Max(128, "At most 128 characters"),
        ],
    )
    .unwrap_or_default();
    let description = text_or(
        &mut issues,
        m,
        "description",
        &[Rule::Max(1024, "At most 1,024 characters")],
        "",
    );
    let database = catalog_name(&mut issues, m, "database");
    let sql = text(&mut issues, m, "sql", true, &sql_rules()).unwrap_or_default();
    let workgroup = workgroup_or_primary(&mut issues, m, "workgroup");
    issues.finish()?;
    Ok(SavedBody {
        name,
        description,
        database,
        sql,
        workgroup,
    })
}

pub fn saved_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = text(
        &mut issues,
        m,
        "id",
        true,
        &[Rule::Matches(&QUERY_ID, "A saved query ID")],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(id)
}

pub fn partitions_body(input: Option<&Value>) -> Result<PartitionsBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let database = catalog_name(&mut issues, m, "database");
    let table = catalog_name(&mut issues, m, "table");
    let workgroup = workgroup_or_primary(&mut issues, m, "workgroup");
    issues.finish()?;
    Ok(PartitionsBody {
        database,
        table,
        workgroup,
    })
}

pub fn cleanup_body(input: Option<&Value>) -> Result<String, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let workgroup = text(&mut issues, m, "workgroup", true, &workgroup_rules()).unwrap_or_default();
    issues.finish()?;
    Ok(workgroup)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_as_zod() {
        let b = query_body(Some(&json!({ "sql": " SELECT 1 " }))).unwrap();
        assert_eq!(
            (b.sql.as_str(), b.workgroup.as_str(), b.database.as_str()),
            ("SELECT 1", "primary", "")
        );
        assert_eq!(
            fields(
                query_body(Some(
                    &json!({ "sql": " ", "database": "a b", "outputLocation": "bucket", "workgroup": 1 })
                ))
                .unwrap_err()
            ),
            json!({
                "sql": ["Enter a query"],
                "database": ["Letters, numbers and underscores"],
                "workgroup": ["Invalid input: expected string, received number"],
                "outputLocation": ["An S3 folder such as s3://my-bucket/results/"],
            })
        );
        assert_eq!(
            fields(workgroup_body(Some(&json!({ "name": "w", "cutoffMb": -5 }))).unwrap_err()),
            json!({ "cutoffMb": ["0 or more", "At least 10 MB, or 0 for no limit"] })
        );
        assert_eq!(
            fields(workgroup_body(Some(&json!({ "name": "w", "cutoffMb": 1.5 }))).unwrap_err()),
            json!({ "cutoffMb": ["A whole number"] })
        );
        assert_eq!(
            fields(workgroup_body(Some(&json!({ "name": "w", "cutoffMb": "5" }))).unwrap_err()),
            json!({ "cutoffMb": ["Enter a number"] })
        );
        assert_eq!(
            fields(queries_query(&json!({ "workgroup": "a b" })).unwrap_err()),
            json!({ "workgroup": ["Letters, numbers, periods, underscores and dashes"] })
        );
        assert_eq!(query_query(&json!({ "id": " abc-1 " })).unwrap().0, "abc-1");
    }
}
