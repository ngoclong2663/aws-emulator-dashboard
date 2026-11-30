//! DTOs. JSON is camelCase, matching `web/src/features/dynamodb/types.ts`.

use serde::{Deserialize, Deserializer, Serialize};
use validator::Validate;

use crate::domain::{
    Item, ItemsPage, KeyAttribute, KeyType, NewIndex, SortOperator, StreamView, TableDetails,
};

fn default_limit() -> i32 {
    50
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateTableRequest {
    #[validate(length(min = 3, max = 255, message = "Use 3 to 255 characters"))]
    pub name: String,
    pub partition_key: KeyAttribute,
    #[serde(default)]
    pub sort_key: Option<KeyAttribute>,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ScanRequest {
    pub index_name: Option<String>,
    #[serde(default = "default_limit")]
    #[validate(range(min = 1, max = 1000, message = "limit must be 1 to 1000"))]
    pub limit: i32,
    pub start_key: Option<Item>,
}

#[derive(Debug, Deserialize)]
pub struct SortRequest {
    pub operator: SortOperator,
    pub value: String,
    pub value2: Option<String>,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct QueryRequestBody {
    pub index_name: Option<String>,
    #[validate(length(min = 1, message = "Enter a partition key value"))]
    pub partition_value: String,
    pub sort: Option<SortRequest>,
    #[serde(default)]
    pub descending: bool,
    #[serde(default = "default_limit")]
    #[validate(range(min = 1, max = 1000, message = "limit must be 1 to 1000"))]
    pub limit: i32,
    pub start_key: Option<Item>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct PutItemRequest {
    pub item: Item,
}

#[derive(Debug, Deserialize, Validate)]
pub struct DeleteItemsRequest {
    #[validate(length(min = 1, max = 1000, message = "Select 1 to 1,000 items"))]
    pub keys: Vec<Item>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableSummaryDto {
    name: String,
    status: String,
    partition_key: KeyAttribute,
    sort_key: Option<KeyAttribute>,
    index_count: usize,
    billing_mode: String,
    created_at: Option<String>,
}

impl From<&TableDetails> for TableSummaryDto {
    fn from(t: &TableDetails) -> Self {
        Self {
            name: t.name.clone(),
            status: t.status.clone(),
            partition_key: t.partition_key.clone(),
            sort_key: t.sort_key.clone(),
            index_count: t.indexes.len(),
            billing_mode: t.billing_mode.clone(),
            created_at: t.created_at.clone(),
        }
    }
}

#[derive(Serialize)]
pub struct ListTablesResponse {
    pub tables: Vec<TableSummaryDto>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexDto {
    name: String,
    kind: &'static str,
    status: Option<String>,
    partition_key: KeyAttribute,
    sort_key: Option<KeyAttribute>,
    projection: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDetailsDto {
    #[serde(flatten)]
    summary: TableSummaryDto,
    arn: Option<String>,
    indexes: Vec<IndexDto>,
    stream_enabled: bool,
    stream_view_type: Option<String>,
    deletion_protection: bool,
}

impl From<TableDetails> for TableDetailsDto {
    fn from(t: TableDetails) -> Self {
        Self {
            summary: (&t).into(),
            arn: t.arn,
            indexes: t
                .indexes
                .into_iter()
                .map(|i| IndexDto {
                    name: i.name,
                    kind: if i.global { "GSI" } else { "LSI" },
                    status: i.status,
                    partition_key: i.partition_key,
                    sort_key: i.sort_key,
                    projection: i.projection,
                })
                .collect(),
            stream_enabled: t.stream_enabled,
            stream_view_type: t.stream_view_type,
            deletion_protection: t.deletion_protection,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemsPageDto {
    items: Vec<Item>,
    count: i32,
    scanned_count: i32,
    last_key: Option<Item>,
}

impl From<ItemsPage> for ItemsPageDto {
    fn from(p: ItemsPage) -> Self {
        Self {
            items: p.items,
            count: p.count,
            scanned_count: p.scanned_count,
            last_key: p.last_key,
        }
    }
}

fn no_key() -> KeyAttribute {
    KeyAttribute {
        name: String::new(),
        kind: KeyType::S,
    }
}

fn trimmed(mut key: KeyAttribute) -> KeyAttribute {
    key.name = key.name.trim().to_owned();
    key
}

#[derive(Debug, Deserialize, Clone, Copy, Default, PartialEq)]
pub enum ProjectionRequest {
    #[default]
    #[serde(rename = "ALL")]
    All,
    #[serde(rename = "KEYS_ONLY")]
    KeysOnly,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateIndexRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default = "no_key")]
    pub partition_key: KeyAttribute,
    pub sort_key: Option<KeyAttribute>,
    #[serde(default)]
    pub projection: ProjectionRequest,
}

impl From<CreateIndexRequest> for NewIndex {
    fn from(r: CreateIndexRequest) -> Self {
        Self {
            name: r.name.trim().to_owned(),
            partition_key: trimmed(r.partition_key),
            sort_key: r.sort_key.map(trimmed),
            keys_only: r.projection == ProjectionRequest::KeysOnly,
        }
    }
}

#[derive(Debug, Deserialize, Validate)]
pub struct IndexQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 255, message = "name is required"))]
    pub name: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct TtlRequest {
    #[validate(required(message = "enabled is required"))]
    pub enabled: Option<bool>,
    #[serde(default)]
    #[validate(length(min = 1, max = 255, message = "Enter an attribute name"))]
    pub attribute: String,
}

/// Tells a missing field (None) from an explicit null (Some(None)).
fn present<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<StreamView>>, D::Error> {
    Option::deserialize(d).map(Some)
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct StreamRequest {
    /// Null turns the stream off. Required, so a typo can't.
    #[serde(default, deserialize_with = "present")]
    pub view_type: Option<Option<StreamView>>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ProtectionRequest {
    #[validate(required(message = "enabled is required"))]
    pub enabled: Option<bool>,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct StatementRequest {
    #[serde(default)]
    #[validate(length(min = 1, max = 8192, message = "Enter a statement"))]
    pub statement: String,
    #[serde(default = "default_limit")]
    #[validate(range(min = 1, max = 1000, message = "limit must be 1 to 1000"))]
    pub limit: i32,
    pub next_token: Option<String>,
}
