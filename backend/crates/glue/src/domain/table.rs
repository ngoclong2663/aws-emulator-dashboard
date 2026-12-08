//! `getTable`'s explanation: which files the table reads, its format, compression, header and
//! partitions, and the bucket's object count, as checks and a verdict.

use std::sync::LazyLock;

use regex::Regex;
use stepfunctions::domain::collate::{js_cmp, locale_cmp};

use super::{
    Check, ObjectRecord, Parameter, Partition, PartitionRecord, Table, TableFile, TableRecord,
    check,
    js::{number_of, slice_utf16},
    rules::{count_text, ddl_of, iso, size_text, summary_of},
};

/// The emulator's limit of objects in one bucket.
pub const BUCKET_OBJECT_LIMIT: usize = 1000;

static COMPRESSED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\.(gz|gzip|bz2|zst|snappy|lz4|deflate)$").expect("a valid pattern")
});
static KEY_VALUE_FOLDER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"/[A-Za-z_][A-Za-z0-9_]*=[^/]+/").expect("a valid pattern"));

/// The data files under a location: not empty, not a folder marker, not a hidden or `_` file.
pub fn data_of(all: Vec<ObjectRecord>) -> Vec<ObjectRecord> {
    all.into_iter()
        .filter(|o| {
            let last = o.key.rsplit('/').next().unwrap_or_default();
            o.size > 0 && !last.starts_with(['_', '.']) && !o.key.ends_with('/')
        })
        .collect()
}

/// The newest 100 files.
pub fn newest(data: &[ObjectRecord]) -> Vec<ObjectRecord> {
    let mut files = data.to_vec();
    files.sort_by_key(|o| std::cmp::Reverse(o.modified_ms.unwrap_or(0)));
    files.truncate(100);
    files
}

/// The file whose first line is checked for a header: the oldest of the newest 100.
pub fn header_key(files: &[ObjectRecord], data: &[ObjectRecord]) -> String {
    files
        .last()
        .or(data.first())
        .map(|o| o.key.clone())
        .unwrap_or_default()
}

/// `partitions.sort(...)`, by their values joined with "/".
pub fn sort_partitions(partitions: &mut [PartitionRecord]) {
    partitions.sort_by(|a, b| locale_cmp(&a.values.join("/"), &b.values.join("/")));
}

/// What `getTable` read about one table.
pub struct TableFacts<'a> {
    pub database: &'a str,
    pub name: &'a str,
    pub table: &'a TableRecord,
    pub partitions: Vec<PartitionRecord>,
    /// The bucket and key prefix of its location.
    pub location: Option<(String, String)>,
    /// The data files under the location (see [`data_of`]).
    pub data: Vec<ObjectRecord>,
    pub bucket_objects: Option<usize>,
    /// The first line of the [`header_key`] file (CSV only).
    pub first_line: Option<String>,
}

fn files_text(n: usize) -> String {
    if n == 1 {
        "1 file".into()
    } else {
        format!("{n} files")
    }
}

fn partitions_text(n: usize) -> String {
    if n == 1 {
        "1 partition".into()
    } else {
        format!("{n} partitions")
    }
}

/// `getTable`: the table, its files and partitions, the checks and the verdict.
pub fn table_of(f: TableFacts) -> Table {
    let t = f.table;
    let summary = summary_of(f.database, t);
    let format = summary.format;
    let data = &f.data;
    let files: Vec<TableFile> = newest(data)
        .into_iter()
        .map(|o| TableFile {
            key: o.key,
            size: o.size,
            modified: iso(o.modified_ms),
        })
        .collect();
    let total_bytes: i64 = data.iter().map(|o| o.size).sum();
    let compressed = format == "Parquet"
        || format == "ORC"
        || (!data.is_empty() && data.iter().all(|o| COMPRESSED.is_match(&o.key)));

    // Partition folders under the location that the catalog doesn't have.
    let keys: Vec<&str> = summary
        .partition_keys
        .iter()
        .map(|k| k.name.as_str())
        .collect();
    let loaded: Vec<String> = f
        .partitions
        .iter()
        .map(|p| {
            keys.iter()
                .enumerate()
                .map(|(i, k)| {
                    format!(
                        "{k}={}",
                        p.values.get(i).map_or("undefined", String::as_str)
                    )
                })
                .collect::<Vec<_>>()
                .join("/")
        })
        .collect();
    let prefix = f.location.as_ref().map(|(_, p)| p.as_str());
    let rest_of = |key: &str| -> String {
        let n = prefix.map_or(0, str::len);
        key.get(n..).unwrap_or_default().to_owned()
    };
    let mut folders: Vec<String> = Vec::new();
    if !keys.is_empty() && prefix.is_some() {
        for o in data {
            let rest = rest_of(&o.key);
            let segments: Vec<&str> = rest.split('/').take(keys.len()).collect();
            if segments.len() == keys.len()
                && segments
                    .iter()
                    .zip(&keys)
                    .all(|(seg, k)| seg.starts_with(&format!("{k}=")))
            {
                let folder = segments.join("/");
                if !folders.contains(&folder) {
                    folders.push(folder);
                }
            }
        }
    }
    let mut unloaded: Vec<String> = folders
        .into_iter()
        .filter(|f| !loaded.contains(f))
        .collect();
    unloaded.sort_by(|a, b| js_cmp(a, b));
    let stray_folders = keys.is_empty()
        && data
            .iter()
            .any(|o| KEY_VALUE_FOLDER.is_match(&rest_of(&o.key)));

    let mut checks: Vec<Check> = Vec::new();
    let location = summary.location.clone();
    if format == "View" {
        checks.push(check(
            "View",
            "info",
            "A view stores a query, not data: querying it runs that query over its tables.",
        ));
    } else {
        match &location {
            None => checks.push(check(
                "Location",
                "fail",
                "The table has no S3 location: queries return no rows.",
            )),
            Some(l) if data.is_empty() => checks.push(check(
                "Location",
                "fail",
                format!(
                    "No files under {l}: queries return no rows. Upload files there, or fix the location."
                ),
            )),
            Some(l) => checks.push(check(
                "Location",
                "pass",
                format!(
                    "{} under {l}, {} in all.",
                    files_text(data.len()),
                    size_text(total_bytes)
                ),
            )),
        }
        if format == "CSV" || format == "JSON" {
            checks.push(check(
                "Format",
                "info",
                format!(
                    "{format} is read whole: every query scans all {}, whatever columns it uses. As Parquet (CREATE TABLE AS SELECT … WITH (format='PARQUET')), a query reads only its columns.",
                    size_text(total_bytes)
                ),
            ));
        } else if format == "Parquet" || format == "ORC" {
            checks.push(check(
                "Format",
                "pass",
                format!("{format} is columnar: a query reads only the columns it uses."),
            ));
        }
        if format == "CSV" || format == "JSON" {
            if compressed {
                checks.push(check(
                    "Compression",
                    "pass",
                    "The files are compressed: Athena reads (and bills) the compressed bytes.",
                ));
            } else if !data.is_empty() {
                checks.push(check(
                    "Compression",
                    "info",
                    "The files aren't compressed. Gzipped, a CSV is often about a third of the size, and a query scans that much less.",
                ));
            }
        }
        if format == "CSV" && !data.is_empty() {
            let line = f.first_line.as_deref();
            let cols: Vec<String> = summary
                .columns
                .iter()
                .map(|c| c.name.to_lowercase())
                .collect();
            let delim = t.parameter("field.delim").unwrap_or(",");
            let looks_like_header = line.is_some_and(|line| {
                split_js(line, delim).iter().any(|v| {
                    let v = shared::zod::js_trim(v);
                    let v = v.strip_prefix('"').unwrap_or(v);
                    let v = v.strip_suffix('"').unwrap_or(v);
                    cols.contains(&v.to_lowercase())
                })
            });
            let skips = number_of(t.parameter("skip.header.line.count").unwrap_or("0")) > 0.0;
            if looks_like_header && !skips {
                checks.push(check(
                    "Header",
                    "fail",
                    format!(
                        "The first line of the files looks like a header ({}), but the table doesn't skip it: it comes back as a row. Add TBLPROPERTIES ('skip.header.line.count'='1').",
                        slice_utf16(line.unwrap_or_default(), 80)
                    ),
                ));
            } else if skips {
                checks.push(check(
                    "Header",
                    "pass",
                    "The table skips the files' first line (skip.header.line.count).",
                ));
            }
        }
        if !keys.is_empty() {
            if !unloaded.is_empty() {
                let shown: Vec<&str> = unloaded.iter().take(5).map(String::as_str).collect();
                checks.push(check(
                    "Partitions",
                    "fail",
                    format!(
                        "{} loaded as partitions: {}{}. Choose Load partitions (MSCK REPAIR TABLE). On AWS a query skips folders that aren't loaded; the emulator reads them anyway.",
                        if unloaded.len() == 1 {
                            "1 folder isn't".to_owned()
                        } else {
                            format!("{} folders aren't", unloaded.len())
                        },
                        shown.join(", "),
                        if unloaded.len() > 5 { ", …" } else { "" }
                    ),
                ));
            } else {
                checks.push(check(
                    "Partitions",
                    "pass",
                    format!(
                        "{} by {}: a query that filters on {} reads only the matching folders.",
                        partitions_text(f.partitions.len()),
                        keys.join(", "),
                        keys[0]
                    ),
                ));
            }
        } else if stray_folders {
            checks.push(check(
                "Partitions",
                "info",
                "The files sit in key=value folders, but the table has no partition keys: every query reads every folder.",
            ));
        }
        if let Some(n) = f.bucket_objects {
            let full = n as f64 >= BUCKET_OBJECT_LIMIT as f64 * 0.9;
            checks.push(check(
                "Bucket",
                if full { "fail" } else { "info" },
                format!(
                    "The bucket holds {} of the 1,000 objects the emulator allows{}.",
                    if n >= BUCKET_OBJECT_LIMIT {
                        "1,000 or more".to_owned()
                    } else {
                        count_text(n)
                    },
                    if full {
                        ": query results and new files will soon be refused"
                    } else {
                        ""
                    }
                ),
            ));
        }
    }
    let failed = checks.iter().find(|c| c.result == "fail");
    let verdict = if format == "View" {
        format!("{} is a view over other tables.", f.name)
    } else if let Some(c) = failed {
        c.text.clone()
    } else {
        format!(
            "Ready to query: {format}, {}, {}{}.",
            files_text(data.len()),
            size_text(total_bytes),
            if keys.is_empty() {
                String::new()
            } else {
                format!(", {}", partitions_text(f.partitions.len()))
            }
        )
    };
    let mut parameters: Vec<Parameter> = t
        .parameters
        .iter()
        .map(|(key, value)| Parameter {
            key: key.clone(),
            value: value.clone(),
        })
        .collect();
    parameters.sort_by(|a, b| locale_cmp(&a.key, &b.key));
    let ddl = ddl_of(f.database, t, format);
    let partitions = f
        .partitions
        .into_iter()
        .map(|p| Partition {
            values: p.values,
            location: p.location.filter(|l| !l.is_empty()),
            created: iso(p.created_ms),
        })
        .collect();
    Table {
        summary,
        serde: t.serde_library.clone(),
        input_format: t.input_format.clone(),
        parameters,
        partitions,
        unloaded,
        files,
        file_count: data.len(),
        total_bytes,
        compressed,
        bucket_objects: f.bucket_objects,
        ddl,
        verdict,
        checks,
    }
}

/// `text.split(separator)` with a string separator (an empty one splits into UTF-16 units).
fn split_js<'a>(text: &'a str, separator: &str) -> Vec<&'a str> {
    if separator.is_empty() {
        return text
            .char_indices()
            .map(|(i, c)| &text[i..i + c.len_utf8()])
            .collect();
    }
    text.split(separator).collect()
}

/// The first line of a text, as `text.split(/\r?\n/)[0]`.
pub fn first_line_of(text: &str) -> String {
    let line = text.split('\n').next().unwrap_or_default();
    line.strip_suffix('\r').unwrap_or(line).to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ColumnRecord;

    fn object(key: &str, size: i64, ms: i64) -> ObjectRecord {
        ObjectRecord {
            key: key.into(),
            size,
            modified_ms: Some(ms),
        }
    }

    #[test]
    fn explains_a_partitioned_csv() {
        let t = TableRecord {
            name: "clicks".into(),
            table_type: Some("EXTERNAL_TABLE".into()),
            has_storage: true,
            location: Some("s3://lake/clicks/".into()),
            columns: vec![ColumnRecord {
                name: "id".into(),
                kind: Some("int".into()),
                comment: None,
            }],
            serde_library: Some("org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe".into()),
            partition_keys: vec![ColumnRecord {
                name: "dt".into(),
                kind: Some("string".into()),
                comment: None,
            }],
            ..TableRecord::default()
        };
        let data = data_of(vec![
            object("clicks/dt=2026-12-01/a.csv", 10, 1),
            object("clicks/dt=2026-12-02/b.csv", 10, 2),
            object("clicks/_SUCCESS", 10, 3),
            object("clicks/", 0, 3),
        ]);
        assert_eq!(data.len(), 2);
        let table = table_of(TableFacts {
            database: "lake",
            name: "clicks",
            table: &t,
            partitions: vec![PartitionRecord {
                values: vec!["2026-12-01".into()],
                location: None,
                created_ms: None,
            }],
            location: Some(("lake".into(), "clicks/".into())),
            data,
            bucket_objects: Some(950),
            first_line: Some("id".into()),
        });
        assert_eq!(table.unloaded, ["dt=2026-12-02"]);
        assert!(
            table
                .verdict
                .starts_with("The first line of the files looks like a header (id)")
        );
        let steps: Vec<&str> = table.checks.iter().map(|c| c.step.as_str()).collect();
        assert_eq!(
            steps,
            [
                "Location",
                "Format",
                "Compression",
                "Header",
                "Partitions",
                "Bucket"
            ]
        );
        assert_eq!(table.checks[5].result, "fail");
        assert_eq!(first_line_of("a,b\r\nc"), "a,b");
    }
}
