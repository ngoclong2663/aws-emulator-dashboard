//! What Glue and S3 answer (records) and what the console's API answers (the types of
//! `web/src/features/glue/types.ts`, with the same field names).

use serde::Serialize;

pub use cloudtrail::domain::{Check, check};

// ---------- Records ----------

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ColumnRecord {
    pub name: String,
    pub kind: Option<String>,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DatabaseRecord {
    pub name: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub created_ms: Option<i64>,
}

/// A catalog table. `parameters` are in the order JavaScript iterates them (integer keys first,
/// then the order the emulator sent).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TableRecord {
    pub name: String,
    pub table_type: Option<String>,
    /// Whether it has a storage descriptor at all.
    pub has_storage: bool,
    pub location: Option<String>,
    pub columns: Vec<ColumnRecord>,
    pub serde_library: Option<String>,
    /// The serde's `field.delim`.
    pub field_delim: Option<String>,
    pub input_format: Option<String>,
    pub compressed: bool,
    pub partition_keys: Vec<ColumnRecord>,
    pub parameters: Vec<(String, String)>,
    pub created_ms: Option<i64>,
}

impl TableRecord {
    /// `t.Parameters?.[key]`.
    pub fn parameter(&self, key: &str) -> Option<&str> {
        self.parameters
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PartitionRecord {
    pub values: Vec<String>,
    pub location: Option<String>,
    pub created_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ObjectRecord {
    pub key: String,
    pub size: i64,
    pub modified_ms: Option<i64>,
}

// ---------- The API's answers ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Column {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TableSummary {
    pub database: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub format: &'static str,
    pub location: Option<String>,
    pub columns: Vec<Column>,
    pub partition_keys: Vec<Column>,
    pub created: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Database {
    pub name: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub created: Option<String>,
    pub tables: Vec<TableSummary>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Catalog {
    pub databases: Vec<Database>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TableFile {
    pub key: String,
    pub size: i64,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Partition {
    pub values: Vec<String>,
    pub location: Option<String>,
    pub created: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Parameter {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Table {
    #[serde(flatten)]
    pub summary: TableSummary,
    pub serde: Option<String>,
    pub input_format: Option<String>,
    pub parameters: Vec<Parameter>,
    pub partitions: Vec<Partition>,
    pub unloaded: Vec<String>,
    pub files: Vec<TableFile>,
    pub file_count: usize,
    pub total_bytes: i64,
    pub compressed: bool,
    pub bucket_objects: Option<usize>,
    pub ddl: String,
    pub verdict: String,
    pub checks: Vec<Check>,
}

/// `databaseSchema`.
#[derive(Debug, Clone, PartialEq)]
pub struct DatabaseBody {
    pub name: String,
    pub description: String,
}
