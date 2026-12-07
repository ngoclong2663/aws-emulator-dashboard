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

use super::{LogsState, dto};
use crate::domain::{Found, InsightsResult, LogGroupDetails};

type ApiResult<T> = Result<T, AppError>;
type Logs = State<LogsState>;

pub async fn list_groups(State(s): Logs) -> ApiResult<Json<Value>> {
    let groups = s.use_cases.list_groups().await?;
    Ok(Json(json!({ "groups": groups })))
}

pub async fn get_group(State(s): Logs, uri: Uri) -> ApiResult<Json<LogGroupDetails>> {
    let name = dto::group_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_group(&name).await?))
}

pub async fn stream_events(State(s): Logs, uri: Uri) -> ApiResult<Json<Value>> {
    let (group, stream) = dto::events_query(&zod::query_of(&uri)?)?;
    let events = s.use_cases.stream_events(&group, &stream).await?;
    Ok(Json(json!({ "events": events })))
}

pub async fn search(State(s): Logs, raw: Bytes) -> ApiResult<Json<Found>> {
    let input = dto::search(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.search(&input).await?))
}

pub async fn insights(State(s): Logs, raw: Bytes) -> ApiResult<Json<InsightsResult>> {
    let input = dto::insights(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.insights(&input).await?))
}

pub async fn put_metric_filter(State(s): Logs, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::metric_filter(body(&raw).as_ref())?;
    s.use_cases.put_metric_filter(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_metric_filter(State(s): Logs, uri: Uri) -> ApiResult<StatusCode> {
    let (group, name) = dto::metric_filter_query(&zod::query_of(&uri)?)?;
    s.use_cases.delete_metric_filter(&group, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_retention(State(s): Logs, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::retention(body(&raw).as_ref())?;
    s.use_cases.set_retention(&input).await?;
    Ok(Json(json!({ "retentionDays": input.days })))
}
