//! What Athena answers (records) and what the console's API answers (the types of
//! `web/src/features/athena/types.ts`, with the same field names).

use serde::Serialize;
use serde_json::Value;

pub use cloudtrail::domain::{Check, check};

// ---------- Records ----------

#[derive(Debug, Clone, Default, PartialEq)]
pub struct QueryRecord {
    pub id: Option<String>,
    pub sql: Option<String>,
    pub state: Option<String>,
    pub reason: Option<String>,
    pub database: Option<String>,
    pub workgroup: Option<String>,
    pub submitted_ms: Option<i64>,
    pub completed_ms: Option<i64>,
    pub bytes: Option<i64>,
    pub statement_type: Option<String>,
    pub sub_type: Option<String>,
    pub output_location: Option<String>,
    pub error_category: Option<i32>,
    pub error_type: Option<i32>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ResultRecord {
    /// (name or label, type)
    pub columns: Vec<(String, String)>,
    pub rows: Vec<Vec<Option<String>>>,
    pub next: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct WorkgroupRecord {
    pub name: String,
    pub state: Option<String>,
    pub description: Option<String>,
    pub output_location: Option<String>,
    pub enforce: Option<bool>,
    pub cutoff: Option<i64>,
    pub engine: Option<String>,
    pub created_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct NamedQueryRecord {
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub database: String,
    pub sql: String,
    pub workgroup: Option<String>,
}

/// A query to start.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct QueryInput {
    pub sql: String,
    pub workgroup: String,
    pub database: Option<String>,
    pub output_location: Option<String>,
}

/// CreateWorkGroup or UpdateWorkGroup.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct WorkgroupInput {
    pub name: String,
    pub description: String,
    pub output_location: Option<String>,
    pub enforce: bool,
    pub cutoff: Option<i64>,
}

// ---------- Requests ----------

/// `querySchema`.
#[derive(Debug, Clone, PartialEq)]
pub struct QueryBody {
    pub sql: String,
    pub database: String,
    pub workgroup: String,
    pub output_location: String,
}

/// `workgroupSchema`.
#[derive(Debug, Clone, PartialEq)]
pub struct WorkgroupBody {
    pub name: String,
    pub description: String,
    pub output_location: String,
    pub enforce: bool,
    pub cutoff_mb: i64,
    pub update: bool,
}

/// `savedSchema`.
#[derive(Debug, Clone, PartialEq)]
pub struct SavedBody {
    pub name: String,
    pub description: String,
    pub database: String,
    pub sql: String,
    pub workgroup: String,
}

/// `partitionsSchema`.
#[derive(Debug, Clone, PartialEq)]
pub struct PartitionsBody {
    pub database: String,
    pub table: String,
    pub workgroup: String,
}

// ---------- The API's answers ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QuerySummary {
    pub id: String,
    pub sql: String,
    pub state: String,
    pub reason: Option<String>,
    pub database: Option<String>,
    pub workgroup: String,
    pub submitted: Option<String>,
    pub completed: Option<String>,
    pub duration_ms: Option<i64>,
    pub bytes: i64,
    pub statement_type: Option<String>,
    pub sub_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct QueryPage {
    pub queries: Vec<QuerySummary>,
    pub next: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ResultColumn {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ResultPage {
    pub columns: Vec<ResultColumn>,
    pub rows: Vec<Vec<Option<String>>>,
    pub next: Option<String>,
}

/// What the query would cost on AWS. `usd` is written as JavaScript writes the number.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub billed_bytes: i64,
    pub usd: Value,
    pub minimum: bool,
    pub free: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReadTable {
    pub database: String,
    pub name: String,
    pub format: String,
    pub compressed: bool,
    pub partition_keys: Vec<String>,
    pub filtered: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    #[serde(flatten)]
    pub summary: QuerySummary,
    pub output_location: Option<String>,
    pub error_category: Option<i32>,
    pub error_type: Option<i32>,
    pub cost: Cost,
    pub tables: Vec<ReadTable>,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub results: Option<ResultPage>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Workgroup {
    pub name: String,
    pub state: String,
    pub description: Option<String>,
    pub output_location: Option<String>,
    pub enforce: bool,
    pub cutoff: Option<i64>,
    pub engine: Option<String>,
    pub created: Option<String>,
    pub result_files: Option<usize>,
    pub bucket_objects: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SavedQuery {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub database: String,
    pub sql: String,
    pub workgroup: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Started {
    pub id: String,
    pub state: String,
}
