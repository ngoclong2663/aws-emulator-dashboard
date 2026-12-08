use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{StatusCode, Uri},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    zod::{self, body},
};

use super::{AthenaState, dto};
use crate::domain::{Query, QueryPage, Started};

type ApiResult<T> = Result<T, AppError>;
type As = State<AthenaState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_queries(State(s): As, uri: Uri) -> ApiResult<Json<QueryPage>> {
    let (workgroup, next) = dto::queries_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.list_queries(&workgroup, &next).await?))
}

pub async fn start_query(State(s): As, raw: Bytes) -> ApiResult<Json<Started>> {
    let b = dto::query_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.start_query(&b).await?))
}

pub async fn get_query(State(s): As, uri: Uri) -> ApiResult<Json<Query>> {
    let (id, next) = dto::query_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_query(&id, &next).await?))
}

pub async fn stop_query(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let id = dto::stop_body(body(&raw).as_ref())?;
    s.use_cases.stop_query(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_workgroups(State(s): As) -> ApiResult<Json<Value>> {
    let workgroups = s.use_cases.list_workgroups().await?;
    Ok(Json(json!({ "workgroups": workgroups })))
}

pub async fn put_workgroup(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::workgroup_body(body(&raw).as_ref())?;
    let name = s.use_cases.put_workgroup(&b).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_workgroup(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::workgroup_query(&query(&uri)?)?;
    s.use_cases.delete_workgroup(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_saved(State(s): As) -> ApiResult<Json<Value>> {
    let queries = s.use_cases.list_saved().await?;
    Ok(Json(json!({ "queries": queries })))
}

pub async fn put_saved(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::saved_body(body(&raw).as_ref())?;
    let id = s.use_cases.put_saved(&b).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_saved(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::saved_query(&query(&uri)?)?;
    s.use_cases.delete_saved(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn load_partitions(State(s): As, raw: Bytes) -> ApiResult<Json<Started>> {
    let b = dto::partitions_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.load_partitions(&b).await?))
}

pub async fn cleanup_results(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let workgroup = dto::cleanup_body(body(&raw).as_ref())?;
    let deleted = s.use_cases.cleanup_results(&workgroup).await?;
    Ok(Json(json!({ "deleted": deleted })))
}
