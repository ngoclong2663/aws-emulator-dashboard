//! `web/src/server/athena/sql.ts`: the tables a query reads, and whether it filters on columns.

use std::sync::LazyLock;

use regex::Regex;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static LINE_COMMENT: LazyLock<Regex> = LazyLock::new(|| re(r"--[^\n]*"));
static BLOCK_COMMENT: LazyLock<Regex> = LazyLock::new(|| re(r"/\*[\s\S]*?\*/"));
static LITERAL: LazyLock<Regex> = LazyLock::new(|| re(r"'(?:[^']|'')*'"));
static TABLE_REF: LazyLock<Regex> = LazyLock::new(|| {
    let ident = r#"(?:"[^"]+"|`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)"#;
    re(&format!(
        r"(?i)(?-u:\b)(?:from|join)\s+({ident}(?:\s*\.\s*{ident}){{0,2}})"
    ))
});
static DOT: LazyLock<Regex> = LazyLock::new(|| re(r"\s*\.\s*"));
static NOT_A_TABLE: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)^(select|unnest|values|lateral)$"));
static WHERE: LazyLock<Regex> = LazyLock::new(|| re(r"(?-u:\b)where(?-u:\b)"));

/// `stripSql`: the SQL without comments and string literals, so names can be read from it.
pub fn strip_sql(sql: &str) -> String {
    let a = LINE_COMMENT.replace_all(sql, " ");
    let b = BLOCK_COMMENT.replace_all(&a, " ");
    LITERAL.replace_all(&b, "''").into_owned()
}

fn unquote(s: &str) -> &str {
    let s = s.strip_prefix(['"', '`']).unwrap_or(s);
    s.strip_suffix(['"', '`']).unwrap_or(s)
}

/// `tablesRead`: the tables a query reads (FROM and JOIN), as (database, name), lowercased.
pub fn tables_read(sql: &str, database: &str) -> Vec<(String, String)> {
    let text = strip_sql(sql);
    let mut out: Vec<(String, String)> = Vec::new();
    for m in TABLE_REF.captures_iter(&text) {
        let parts: Vec<&str> = DOT.split(&m[1]).map(unquote).collect();
        if parts.len() == 1 && NOT_A_TABLE.is_match(parts[0]) {
            continue;
        }
        let name = parts[parts.len() - 1].to_lowercase();
        let db = if parts.len() >= 2 {
            parts[parts.len() - 2].to_owned()
        } else if database.is_empty() {
            "default".to_owned()
        } else {
            database.to_owned()
        }
        .to_lowercase();
        if !out.iter().any(|(d, n)| *d == db && *n == name) {
            out.push((db, name));
        }
    }
    out
}

/// `filtersOn`: whether the query's WHERE clause names one of these columns.
pub fn filters_on(sql: &str, columns: &[String]) -> bool {
    let text = strip_sql(sql).to_lowercase();
    let parts: Vec<&str> = WHERE.split(&text).collect();
    let clause = parts[1..].join(" where ");
    if clause.is_empty() {
        return false;
    }
    columns.iter().any(|c| {
        Regex::new(&format!(
            r#"(^|[^a-z0-9_])"?{}"?\s*(=|in(?-u:\b)|between(?-u:\b)|<|>|like(?-u:\b))"#,
            c.to_lowercase()
        ))
        .is_ok_and(|r| r.is_match(&clause))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_tables_and_filters() {
        assert_eq!(
            tables_read(
                "SELECT * FROM \"Lake\".\"Sales\" s JOIN b ON 1=1 -- from x\n WHERE a = 'from y'",
                ""
            ),
            [
                ("lake".to_owned(), "sales".to_owned()),
                ("default".to_owned(), "b".to_owned())
            ]
        );
        assert_eq!(
            tables_read("select * from (select 1) join unnest(x)", "db"),
            Vec::<(String, String)>::new()
        );
        assert!(filters_on(
            "SELECT * FROM t WHERE region = 'eu'",
            &["region".to_owned()]
        ));
        assert!(!filters_on("SELECT region FROM t", &["region".to_owned()]));
        assert!(!filters_on(
            "SELECT * FROM t WHERE amount > 1",
            &["region".to_owned()]
        ));
    }
}
