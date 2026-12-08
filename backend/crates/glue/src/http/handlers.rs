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

use super::{GlueState, dto};
use crate::domain::{Catalog, Table};

type ApiResult<T> = Result<T, AppError>;
type As = State<GlueState>;

pub async fn get_catalog(State(s): As) -> ApiResult<Json<Catalog>> {
    Ok(Json(s.use_cases.get_catalog().await?))
}

pub async fn get_table(State(s): As, uri: Uri) -> ApiResult<Json<Table>> {
    let (database, name) = dto::table_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_table(&database, &name).await?))
}

pub async fn put_database(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::database_body(body(&raw).as_ref())?;
    let name = s.use_cases.put_database(&b).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_database(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::database_query(&zod::query_of(&uri)?)?;
    s.use_cases.delete_database(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_table(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (database, name) = dto::table_query(&zod::query_of(&uri)?)?;
    s.use_cases.delete_table(&database, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}
