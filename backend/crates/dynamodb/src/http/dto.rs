//! DTOs. JSON is camelCase, matching `web/src/features/dynamodb/types.ts`.

use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::domain::{Item, ItemsPage, KeyAttribute, SortOperator, TableDetails};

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
