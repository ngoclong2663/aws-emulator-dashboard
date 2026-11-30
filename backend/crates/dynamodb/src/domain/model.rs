use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// An attribute value in DynamoDB JSON. Serde's externally tagged form is exactly the wire
/// format: `{"S": "x"}`, `{"N": "42"}`, `{"M": {...}}`. Binary values are base64 strings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum AttrValue {
    S(String),
    N(String),
    B(String),
    #[serde(rename = "BOOL")]
    Bool(bool),
    #[serde(rename = "NULL")]
    Null(bool),
    #[serde(rename = "SS")]
    Ss(Vec<String>),
    #[serde(rename = "NS")]
    Ns(Vec<String>),
    #[serde(rename = "BS")]
    Bs(Vec<String>),
    L(Vec<AttrValue>),
    M(BTreeMap<String, AttrValue>),
}

pub type Item = BTreeMap<String, AttrValue>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum KeyType {
    S,
    N,
    B,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyAttribute {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: KeyType,
}

#[derive(Debug, Clone)]
pub struct IndexSummary {
    pub name: String,
    pub global: bool,
    pub status: Option<String>,
    pub partition_key: KeyAttribute,
    pub sort_key: Option<KeyAttribute>,
    pub projection: String,
}

#[derive(Debug, Clone)]
pub struct TableDetails {
    pub name: String,
    pub status: String,
    pub partition_key: KeyAttribute,
    pub sort_key: Option<KeyAttribute>,
    pub billing_mode: String,
    pub created_at: Option<String>,
    pub arn: Option<String>,
    pub indexes: Vec<IndexSummary>,
    pub stream_enabled: bool,
    pub stream_view_type: Option<String>,
    pub deletion_protection: bool,
}

#[derive(Debug, Clone)]
pub struct ItemsPage {
    pub items: Vec<Item>,
    pub count: i32,
    pub scanned_count: i32,
    pub last_key: Option<Item>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum SortOperator {
    #[serde(rename = "=")]
    Eq,
    #[serde(rename = "<")]
    Lt,
    #[serde(rename = "<=")]
    Le,
    #[serde(rename = ">")]
    Gt,
    #[serde(rename = ">=")]
    Ge,
    #[serde(rename = "begins_with")]
    BeginsWith,
    #[serde(rename = "between")]
    Between,
}

#[derive(Debug, Clone)]
pub struct SortCondition {
    pub operator: SortOperator,
    pub value: String,
    pub value2: Option<String>,
}

/// A ready-to-send key condition with placeholders for every name and value.
#[derive(Debug, Clone, PartialEq)]
pub struct KeyCondition {
    pub expression: String,
    pub names: Vec<(String, String)>,
    pub values: Vec<(String, AttrValue)>,
}

#[derive(Debug, Clone)]
pub struct QueryRequest {
    pub index_name: Option<String>,
    pub condition: KeyCondition,
    pub descending: bool,
    pub limit: i32,
    pub start_key: Option<Item>,
}

#[derive(Debug, Clone)]
pub struct NewIndex {
    pub name: String,
    pub partition_key: KeyAttribute,
    pub sort_key: Option<KeyAttribute>,
    pub keys_only: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TimeToLive {
    pub status: String,
    pub attribute: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatementResult {
    pub items: Vec<Item>,
    pub next_token: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum StreamView {
    #[serde(rename = "KEYS_ONLY")]
    KeysOnly,
    #[serde(rename = "NEW_IMAGE")]
    NewImage,
    #[serde(rename = "OLD_IMAGE")]
    OldImage,
    #[serde(rename = "NEW_AND_OLD_IMAGES")]
    NewAndOldImages,
}
