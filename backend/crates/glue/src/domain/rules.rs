//! The pure parts of `web/src/server/glue/catalog.ts` and `web/src/features/glue/lib/glue.ts`.

use shared::aws::iso_from_millis;

use super::{
    Column, ColumnRecord, TableRecord, TableSummary,
    js::{grouped, to_fixed},
};

/// `iso(date)`.
pub fn iso(ms: Option<i64>) -> Option<String> {
    ms.map(iso_from_millis)
}

/// `columnOf`.
pub fn column_of(c: &ColumnRecord) -> Column {
    Column {
        name: c.name.clone(),
        kind: c.kind.clone().unwrap_or_default(),
        comment: c.comment.clone(),
    }
}

/// `formatOf`: "CSV", "JSON", "Parquet", "ORC", "Avro", "View" or "Other".
pub fn format_of(t: &TableRecord) -> &'static str {
    if t.table_type.as_deref() == Some("VIRTUAL_VIEW") {
        return "View";
    }
    let s = format!(
        "{} {} {}",
        t.serde_library.as_deref().unwrap_or_default(),
        t.input_format.as_deref().unwrap_or_default(),
        t.parameter("classification").unwrap_or_default()
    )
    .to_lowercase();
    if s.contains("parquet") {
        "Parquet"
    } else if s.contains("orc") {
        "ORC"
    } else if s.contains("avro") {
        "Avro"
    } else if s.contains("json") {
        "JSON"
    } else if s.contains("lazysimpleserde")
        || s.contains("opencsvserde")
        || s.contains("csv")
        || s.contains("textinputformat")
    {
        "CSV"
    } else {
        "Other"
    }
}

/// `summaryOf`.
pub fn summary_of(database: &str, t: &TableRecord) -> TableSummary {
    TableSummary {
        database: database.to_owned(),
        name: t.name.clone(),
        kind: t.table_type.clone().unwrap_or_default(),
        format: format_of(t),
        location: t.location.clone().filter(|l| !l.is_empty()),
        columns: t.columns.iter().map(column_of).collect(),
        partition_keys: t.partition_keys.iter().map(column_of).collect(),
        created: iso(t.created_ms),
    }
}

/// `splitS3`: "s3://bucket/a/b/" as its bucket and key prefix ("a/b/").
pub fn split_s3(uri: &str) -> Option<(String, String)> {
    let rest = uri
        .strip_prefix("s3://")
        .or_else(|| uri.strip_prefix("s3a://"))?;
    let (bucket, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i + 1..]),
        None => (rest, ""),
    };
    // `.*` stops at a line break.
    if bucket.is_empty() || path.contains(['\n', '\r', '\u{2028}', '\u{2029}']) {
        return None;
    }
    let prefix = if !path.is_empty() && !path.ends_with('/') {
        format!("{path}/")
    } else {
        path.to_owned()
    };
    Some((bucket.to_owned(), prefix))
}

/// `sizeText` (`bytes` in catalog.ts): "512 bytes", "1.5 KB", "2.0 MB".
pub fn size_text(n: i64) -> String {
    let x = n as f64;
    if n < 1024 {
        format!("{n} bytes")
    } else if n < 1024 * 1024 {
        format!("{} KB", to_fixed(x / 1024.0, 1))
    } else {
        format!("{} MB", to_fixed(x / 1024.0 / 1024.0, 1))
    }
}

/// `n.toLocaleString("en-US")`.
pub fn count_text(n: usize) -> String {
    grouped(n as i64)
}

fn quote(name: &str) -> String {
    format!("`{name}`")
}

/// `ddlOf`: a CREATE statement for the table, from its catalog entry.
pub fn ddl_of(database: &str, t: &TableRecord, format: &str) -> String {
    if format == "View" {
        return format!(
            "-- {database}.{} is a view; the catalog doesn't keep its SQL in a form the console can show.",
            t.name
        );
    }
    let typed = |c: &ColumnRecord| {
        format!(
            "{} {}",
            quote(&c.name),
            c.kind.as_deref().unwrap_or("string")
        )
    };
    let cols: Vec<String> = t
        .columns
        .iter()
        .map(|c| format!("  {}", typed(c)))
        .collect();
    let parts = if t.partition_keys.is_empty() {
        String::new()
    } else {
        let keys: Vec<String> = t.partition_keys.iter().map(typed).collect();
        format!("\nPARTITIONED BY ({})", keys.join(", "))
    };
    let lazy = t
        .serde_library
        .as_deref()
        .is_some_and(|l| l.contains("LazySimpleSerDe"));
    let row = if format == "CSV" && lazy {
        format!(
            "\nROW FORMAT DELIMITED FIELDS TERMINATED BY '{}'",
            t.field_delim.as_deref().unwrap_or(",")
        )
    } else if format == "Parquet" {
        "\nSTORED AS PARQUET".to_owned()
    } else if format == "ORC" {
        "\nSTORED AS ORC".to_owned()
    } else if let Some(lib) = t.serde_library.as_deref().filter(|l| !l.is_empty()) {
        format!("\nROW FORMAT SERDE '{lib}'")
    } else {
        String::new()
    };
    let props: Vec<String> = t
        .parameters
        .iter()
        .filter(|(k, _)| {
            !["transient_lastDdlTime", "EXTERNAL", "classification"].contains(&k.as_str())
        })
        .map(|(k, v)| format!("'{k}'='{v}'"))
        .collect();
    let tbl = if props.is_empty() {
        String::new()
    } else {
        format!("\nTBLPROPERTIES ({})", props.join(", "))
    };
    format!(
        "CREATE EXTERNAL TABLE {}.{} (\n{}\n){parts}{row}\nLOCATION '{}'{tbl}",
        quote(database),
        quote(&t.name),
        cols.join(",\n"),
        t.location.as_deref().unwrap_or_default()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn csv() -> TableRecord {
        TableRecord {
            name: "sales".into(),
            table_type: Some("EXTERNAL_TABLE".into()),
            has_storage: true,
            location: Some("s3://lake/raw/".into()),
            columns: vec![
                ColumnRecord {
                    name: "id".into(),
                    kind: Some("int".into()),
                    comment: None,
                },
                ColumnRecord {
                    name: "name".into(),
                    kind: None,
                    comment: None,
                },
            ],
            serde_library: Some("org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe".into()),
            field_delim: Some("|".into()),
            parameters: vec![
                ("classification".into(), "csv".into()),
                ("skip.header.line.count".into(), "1".into()),
            ],
            ..TableRecord::default()
        }
    }

    #[test]
    fn reads_tables_as_the_console() {
        let t = csv();
        assert_eq!(format_of(&t), "CSV");
        assert_eq!(
            ddl_of("lake", &t, "CSV"),
            "CREATE EXTERNAL TABLE `lake`.`sales` (\n  `id` int,\n  `name` string\n)\nROW FORMAT DELIMITED FIELDS TERMINATED BY '|'\nLOCATION 's3://lake/raw/'\nTBLPROPERTIES ('skip.header.line.count'='1')"
        );
        assert_eq!(
            split_s3("s3://lake/raw"),
            Some(("lake".into(), "raw/".into()))
        );
        assert_eq!(split_s3("s3://lake"), Some(("lake".into(), String::new())));
        assert_eq!(split_s3("s3://lake/"), Some(("lake".into(), String::new())));
        assert_eq!(split_s3("http://x"), None);
        assert_eq!(size_text(1023), "1023 bytes");
        assert_eq!(size_text(1280), "1.3 KB");
        assert_eq!(size_text(5 * 1024 * 1024), "5.0 MB");
    }
}
