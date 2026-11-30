use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use shared::{
    aws::now_iso,
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{DynamoDbState, dto::*};
use crate::{
    application::QueryInput,
    domain::{SortCondition, StatementResult, TimeToLive},
    error::DynamoDbError,
};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_tables(State(db): State<DynamoDbState>) -> ApiResult<Json<ListTablesResponse>> {
    let tables = db.use_cases.list_tables().await?;
    Ok(Json(ListTablesResponse {
        tables: tables.iter().map(Into::into).collect(),
    }))
}

pub async fn create_table(
    State(db): State<DynamoDbState>,
    ValidatedJson(body): ValidatedJson<CreateTableRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim().to_owned();
    db.use_cases
        .create_table(&name, &body.partition_key, body.sort_key.as_ref())
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "name": name }))).into_response())
}

pub async fn get_table(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
) -> ApiResult<Json<TableDetailsDto>> {
    Ok(Json(db.use_cases.get_table(&table).await?.into()))
}

pub async fn delete_table(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
) -> ApiResult<StatusCode> {
    db.use_cases.delete_table(&table).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Live item count (Scan + Select COUNT): DescribeTable's ItemCount is always 0 in the emulator.
pub async fn count_items(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let count = db.use_cases.count_items(&table).await?;
    Ok(Json(json!({ "count": count, "countedAt": now_iso() })))
}

pub async fn scan_items(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<ScanRequest>,
) -> ApiResult<Json<ItemsPageDto>> {
    Ok(Json(
        db.use_cases
            .scan_items(&table, body.index_name, body.limit, body.start_key)
            .await?
            .into(),
    ))
}

pub async fn query_items(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<QueryRequestBody>,
) -> ApiResult<Json<ItemsPageDto>> {
    let input = QueryInput {
        index_name: body.index_name,
        partition_value: body.partition_value,
        sort: body.sort.map(|s| SortCondition {
            operator: s.operator,
            value: s.value,
            value2: s.value2,
        }),
        descending: body.descending,
        limit: body.limit,
        start_key: body.start_key,
    };
    Ok(Json(db.use_cases.query_items(&table, input).await?.into()))
}

pub async fn put_item(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<PutItemRequest>,
) -> ApiResult<StatusCode> {
    db.use_cases.put_item(&table, body.item).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_items(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<DeleteItemsRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let deleted = db.use_cases.delete_items(&table, body.keys).await?;
    Ok(Json(json!({ "deleted": deleted })))
}

pub async fn create_index(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateIndexRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim().to_owned();
    db.use_cases.create_index(&table, body.into()).await?;
    Ok((StatusCode::CREATED, Json(json!({ "name": name }))).into_response())
}

pub async fn delete_index(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedQuery(q): ValidatedQuery<IndexQuery>,
) -> ApiResult<StatusCode> {
    db.use_cases.delete_index(&table, &q.name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_ttl(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
) -> ApiResult<Json<TimeToLive>> {
    Ok(Json(db.use_cases.ttl(&table).await?))
}

pub async fn set_ttl(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<TtlRequest>,
) -> ApiResult<StatusCode> {
    let enabled = body.enabled.unwrap_or_default();
    db.use_cases
        .set_ttl(&table, enabled, body.attribute.trim())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_stream(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<StreamRequest>,
) -> ApiResult<StatusCode> {
    let view = body
        .view_type
        .ok_or_else(|| DynamoDbError::field("viewType", "viewType is required"))?;
    db.use_cases.set_stream(&table, view).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_protection(
    State(db): State<DynamoDbState>,
    Path(table): Path<String>,
    ValidatedJson(body): ValidatedJson<ProtectionRequest>,
) -> ApiResult<StatusCode> {
    let enabled = body.enabled.unwrap_or_default();
    db.use_cases.set_protection(&table, enabled).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// PartiQL: can also insert, update and delete.
pub async fn execute(
    State(db): State<DynamoDbState>,
    ValidatedJson(body): ValidatedJson<StatementRequest>,
) -> ApiResult<Json<StatementResult>> {
    let result = db
        .use_cases
        .execute(body.statement.trim(), body.limit, body.next_token)
        .await?;
    Ok(Json(result))
}
