//! The pure parts of `web/src/server/athena/queries.ts` and `web/src/features/athena/lib/athena.ts`:
//! a query's summary, its cost on AWS, its results, and why it succeeded or failed.

use std::sync::LazyLock;

use glue::domain::{
    js::{grouped, json_number, to_fixed, to_precision},
    rules::iso,
};
use regex::Regex;

use super::{
    Check, Cost, QueryRecord, QuerySummary, ReadTable, ResultColumn, ResultPage, ResultRecord,
    check,
};

/// Athena's on-demand price: $5 per TB scanned, rounded up to the megabyte, with a 10 MB minimum.
pub const PRICE_PER_TB: f64 = 5.0;
pub const MIN_BILLED_BYTES: i64 = 10 * 1024 * 1024;
/// Rows of results a page shows.
pub const PAGE_ROWS: i32 = 500;
pub const DONE: [&str; 3] = ["SUCCEEDED", "FAILED", "CANCELLED"];

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static TABLE_NOT_FOUND: LazyLock<Regex> = LazyLock::new(|| {
    re(r"TABLE_NOT_FOUND: .*Table '(?:[^.']+\.)?([^.']+)\.([^.']+)' does not exist")
});
static COLUMN_NOT_FOUND: LazyLock<Regex> =
    LazyLock::new(|| re(r"COLUMN_NOT_FOUND: .*Column '([^']+)' cannot be resolved"));
static TOO_MANY_ROWS: LazyLock<Regex> = LazyLock::new(|| re(r"exceeded the 10000 rows"));
static EXISTS: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)AlreadyExistsException|already exist"));
static SYNTAX: LazyLock<Regex> = LazyLock::new(|| re(r#"(?i)syntax error|near ""#));
static ADD_PARTITION: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)ADD\s+PARTITION"));

/// `bytesText`: "512 bytes", "1.5 KB", "2.0 MB", "1.25 GB".
pub fn bytes_text(n: i64) -> String {
    let x = n as f64;
    if n < 1024 {
        format!("{} bytes", grouped(n))
    } else if n < 1024 * 1024 {
        format!("{} KB", to_fixed(x / 1024.0, 1))
    } else if n < 1024 * 1024 * 1024 {
        format!("{} MB", to_fixed(x / 1024.0 / 1024.0, 1))
    } else {
        format!("{} GB", to_fixed(x / 1_073_741_824.0, 2))
    }
}

/// `usdText`: "$0", "$1.25", "$0.000048".
pub fn usd_text(usd: f64) -> String {
    if usd == 0.0 {
        "$0".into()
    } else if usd >= 0.01 {
        format!("${}", to_fixed(usd, 2))
    } else {
        format!("${}", to_precision(usd, 2))
    }
}

/// `summaryOf`.
pub fn summary_of(q: &QueryRecord) -> QuerySummary {
    let duration_ms = match (q.submitted_ms, q.completed_ms) {
        (Some(s), Some(c)) => Some(c - s),
        _ => None,
    };
    QuerySummary {
        id: q.id.clone().unwrap_or_default(),
        sql: q.sql.clone().unwrap_or_default(),
        state: q.state.clone().unwrap_or_else(|| "QUEUED".into()),
        reason: q.reason.clone().filter(|r| !r.is_empty()),
        database: q.database.clone().filter(|d| !d.is_empty()),
        workgroup: q.workgroup.clone().unwrap_or_else(|| "primary".into()),
        submitted: iso(q.submitted_ms),
        completed: iso(q.completed_ms),
        duration_ms,
        bytes: q.bytes.unwrap_or(0),
        statement_type: q.statement_type.clone(),
        sub_type: q.sub_type.clone(),
    }
}

/// The cost, with `usd` as a number for the texts.
pub struct Priced {
    pub cost: Cost,
    pub usd: f64,
}

/// `costOf`: at $5 per TB, rounded up to the megabyte, with a 10 MB minimum; DDL, utility
/// statements and queries that didn't succeed are free.
pub fn cost_of(bytes: i64, statement_type: Option<&str>, state: &str) -> Priced {
    if state != "SUCCEEDED" || matches!(statement_type, Some("DDL" | "UTILITY")) {
        return Priced {
            cost: Cost {
                billed_bytes: 0,
                usd: json_number(0.0),
                minimum: false,
                free: true,
            },
            usd: 0.0,
        };
    }
    let mb = 1024 * 1024;
    let billed_bytes = MIN_BILLED_BYTES.max((bytes.max(0) + mb - 1) / mb * mb);
    let usd = (billed_bytes as f64 / 1_099_511_627_776.0) * PRICE_PER_TB;
    Priced {
        cost: Cost {
            billed_bytes,
            usd: json_number(usd),
            minimum: billed_bytes == MIN_BILLED_BYTES,
            free: false,
        },
        usd,
    }
}

/// `resultsOf`'s page: a first page loses its header row (the column names).
pub fn page_of(r: ResultRecord, first: bool) -> ResultPage {
    let columns: Vec<ResultColumn> = r
        .columns
        .into_iter()
        .map(|(name, kind)| ResultColumn { name, kind })
        .collect();
    let mut rows = r.rows;
    if first
        && !rows.is_empty()
        && !columns.is_empty()
        && rows[0].iter().enumerate().all(|(i, v)| {
            columns
                .get(i)
                .is_some_and(|c| v.as_deref() == Some(c.name.as_str()))
        })
    {
        rows.remove(0);
    }
    ResultPage {
        columns,
        rows,
        next: r.next,
    }
}

/// A verdict and its checks.
pub type Explained = (String, Vec<Check>);

/// `successChecks`.
pub fn success_checks(
    q: &QuerySummary,
    priced: &Priced,
    tables: &[ReadTable],
    results: Option<&ResultPage>,
) -> Explained {
    let mut checks = Vec::new();
    let secs = q
        .duration_ms
        .map(|ms| format!(" in {} s", to_fixed(ms as f64 / 1000.0, 1)))
        .unwrap_or_default();
    match q.statement_type.as_deref() {
        Some("DDL") => {
            checks.push(check(
                "Cost on AWS",
                "pass",
                "Free: Athena doesn't charge for DDL statements (CREATE, DROP, ALTER, MSCK REPAIR TABLE).",
            ));
            let what = q.sub_type.as_deref().filter(|s| !s.is_empty()).map_or_else(
                || "statement".to_owned(),
                |s| s.replace('_', " ").to_lowercase(),
            );
            return (format!("Succeeded{secs}: {what} done."), checks);
        }
        Some("UTILITY") => {
            checks.push(check(
                "Cost on AWS",
                "pass",
                "Free: SHOW, DESCRIBE and EXPLAIN scan no data.",
            ));
            return (format!("Succeeded{secs}."), checks);
        }
        _ => {}
    }
    let rows = match results {
        Some(r) => {
            let n = r.rows.len();
            format!(
                "{}{} {}",
                grouped(n as i64),
                if r.next.is_some() { "+" } else { "" },
                if n == 1 && r.next.is_none() {
                    "row"
                } else {
                    "rows"
                }
            )
        }
        None => "no rows read".into(),
    };
    let cost = &priced.cost;
    checks.push(check(
        "Scanned",
        "info",
        format!("{} read from S3.", bytes_text(q.bytes)),
    ));
    checks.push(check(
        "Cost on AWS",
        "info",
        if cost.minimum {
            format!(
                "{}: billed as 10 MB, the minimum per query, although it scanned {}. At $5 per TB.",
                usd_text(priced.usd),
                bytes_text(q.bytes)
            )
        } else {
            format!(
                "{}: {} billed (rounded up to the megabyte) at $5 per TB.",
                usd_text(priced.usd),
                bytes_text(cost.billed_bytes)
            )
        },
    ));
    for t in tables {
        let label = format!("{}.{}", t.database, t.name);
        if t.format == "CSV" || t.format == "JSON" {
            checks.push(check(
                "Format",
                "info",
                format!(
                    "{label} is {}{}: read whole, every column. As Parquet, a query reads only the columns it uses{}.",
                    t.format,
                    if t.compressed { ", compressed" } else { "" },
                    if t.compressed {
                        ""
                    } else {
                        ", and gzip alone would scan about a third"
                    }
                ),
            ));
        } else if t.format == "Parquet" || t.format == "ORC" {
            checks.push(check(
                "Format",
                "pass",
                format!(
                    "{label} is {}: the query read only the columns it uses.",
                    t.format
                ),
            ));
        }
        if !t.partition_keys.is_empty() {
            let keys = t.partition_keys.join(", ");
            checks.push(if t.filtered {
                check(
                    "Partitions",
                    "pass",
                    format!(
                        "The query filters on {keys}, the partition key of {label}: it read only the matching folders."
                    ),
                )
            } else {
                check(
                    "Partitions",
                    "info",
                    format!(
                        "{label} is partitioned by {keys}, but the query doesn't filter on it: it read every partition."
                    ),
                )
            });
        }
    }
    (
        format!(
            "Succeeded{secs}: {rows}, {} scanned. On AWS: {}{}.",
            bytes_text(q.bytes),
            usd_text(priced.usd),
            if cost.minimum {
                " (the 10 MB minimum)"
            } else {
                ""
            }
        ),
        checks,
    )
}

/// The database and table a TABLE_NOT_FOUND reason names.
pub fn missing_table(reason: &str) -> Option<(String, String)> {
    let c = TABLE_NOT_FOUND.captures(reason)?;
    Some((c[1].to_owned(), c[2].to_owned()))
}

/// The column a COLUMN_NOT_FOUND reason names.
pub fn missing_column(reason: &str) -> Option<String> {
    Some(COLUMN_NOT_FOUND.captures(reason)?[1].to_owned())
}

/// The verdict for a missing table, from the catalog: (database, its table names), by name.
pub fn missing_table_text(db: &str, table: &str, catalog: &[(String, Vec<String>)]) -> String {
    let elsewhere: Vec<&str> = catalog
        .iter()
        .filter(|(_, tables)| tables.iter().any(|t| t == table))
        .map(|(d, _)| d.as_str())
        .collect();
    if let Some(first) = elsewhere.first() {
        return format!(
            "Database {db} has no table {table}: it's in {}. Write {first}.{table}, or pick {first} as the database.",
            elsewhere.join(", ")
        );
    }
    match catalog.iter().find(|(d, _)| d == db) {
        Some((_, tables)) => format!(
            "No database has a table {table}. Tables in {db}: {}.",
            if tables.is_empty() {
                "none".to_owned()
            } else {
                tables.join(", ")
            }
        ),
        None => format!(
            "There is no database {db}{}.",
            if catalog.is_empty() {
                String::new()
            } else {
                let names: Vec<&str> = catalog.iter().map(|(d, _)| d.as_str()).collect();
                format!("; the databases are {}", names.join(", "))
            }
        ),
    }
}

/// The verdict for a missing column: each table read, as "name (columns)".
pub fn missing_column_text(column: &str, lists: &[String]) -> String {
    format!(
        "No table this query reads has a column {column}.{}",
        if lists.is_empty() {
            String::new()
        } else {
            format!(" Columns: {}.", lists.join("; "))
        }
    )
}

/// The rest of `failureOf`, after the missing table and column: the emulator's limits, a table
/// that exists, SQLite's syntax errors, or the reason itself.
pub fn other_failure(reason: &str, sql: &str, mut checks: Vec<Check>) -> Explained {
    let found = if TOO_MANY_ROWS.is_match(reason) {
        Some((
            "Emulator",
            "The result has more than 10,000 rows, which is all the emulator keeps for one query (AWS has no such limit). Aggregate, filter or add LIMIT, or test this on AWS.",
        ))
    } else if EXISTS.is_match(reason) {
        Some((
            "Table",
            "A table with that name already exists. Drop it first (DROP TABLE), or pick another name.",
        ))
    } else if SYNTAX.is_match(reason) {
        Some((
            "Emulator",
            if ADD_PARTITION.is_match(sql) {
                "The emulator's engine (SQLite underneath) can't run ALTER TABLE … ADD PARTITION; Athena would. Load the partitions with MSCK REPAIR TABLE (Load partitions on the table's page) instead."
            } else {
                "The emulator's engine (SQLite underneath) can't run this statement; Athena may. Test it on AWS, or write it another way."
            },
        ))
    } else {
        None
    };
    match found {
        Some((step, text)) => {
            checks.push(check(step, "fail", text));
            (text.to_owned(), checks)
        }
        None => (format!("Failed: {reason}"), checks),
    }
}

/// A cancelled query.
pub fn cancelled(q: &QuerySummary) -> Explained {
    (
        format!(
            "Cancelled: {}.",
            q.reason.as_deref().unwrap_or("stopped before it finished")
        ),
        vec![check(
            "Cost on AWS",
            "info",
            "On AWS, a cancelled query is billed for the data it scanned before it stopped.",
        )],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prices_as_the_console() {
        let p = cost_of(108_101, Some("DML"), "SUCCEEDED");
        assert!(p.cost.minimum);
        assert_eq!(usd_text(p.usd), "$0.000048");
        let p = cost_of(11 * 1024 * 1024 + 1, Some("DML"), "SUCCEEDED");
        assert_eq!(p.cost.billed_bytes, 12 * 1024 * 1024);
        assert!(!p.cost.minimum);
        assert!(cost_of(5, Some("DDL"), "SUCCEEDED").cost.free);
        assert_eq!(bytes_text(108_101), "105.6 KB");
        assert_eq!(bytes_text(1000), "1,000 bytes");
        assert_eq!(bytes_text(3 * 1024 * 1024 * 1024), "3.00 GB");
        assert_eq!(usd_text(0.05), "$0.05");
        assert_eq!(
            missing_table(
                "TABLE_NOT_FOUND: line 1:15: Table 'awsdatacatalog.lake.nope' does not exist"
            ),
            Some(("lake".into(), "nope".into()))
        );
        assert_eq!(
            missing_column("COLUMN_NOT_FOUND: line 1:8: Column 'nope' cannot be resolved"),
            Some("nope".into())
        );
        let catalog = vec![
            ("a".to_owned(), vec!["t".to_owned()]),
            ("b".to_owned(), vec![]),
        ];
        assert_eq!(
            missing_table_text("b", "t", &catalog),
            "Database b has no table t: it's in a. Write a.t, or pick a as the database."
        );
        assert_eq!(
            missing_table_text("b", "x", &catalog),
            "No database has a table x. Tables in b: none."
        );
        assert_eq!(
            missing_table_text("c", "x", &catalog),
            "There is no database c; the databases are a, b."
        );
    }

    #[test]
    fn drops_the_header_row() {
        let r = ResultRecord {
            columns: vec![("region".into(), "varchar".into())],
            rows: vec![vec![Some("region".into())], vec![Some("eu".into())]],
            next: None,
        };
        assert_eq!(page_of(r.clone(), true).rows.len(), 1);
        assert_eq!(page_of(r, false).rows.len(), 2);
    }
}
