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

use super::{ConfigState, dto};
use crate::domain::{ConfigStatus, Resource, ResourceList, Rule};

type ApiResult<T> = Result<T, AppError>;
type As = State<ConfigState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn get_status(State(s): As) -> ApiResult<Json<ConfigStatus>> {
    Ok(Json(s.use_cases.get_status().await?))
}

pub async fn put_setup(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let b = dto::setup_body(body(&raw).as_ref())?;
    s.use_cases.put_setup(&b).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn start_recorder(State(s): As) -> ApiResult<StatusCode> {
    s.use_cases.set_recording(true).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn stop_recorder(State(s): As) -> ApiResult<StatusCode> {
    s.use_cases.set_recording(false).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_rules(State(s): As) -> ApiResult<Json<Value>> {
    let rules = s.use_cases.list_rules().await?;
    Ok(Json(json!({ "rules": rules })))
}

pub async fn put_rule(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::rule_body(body(&raw).as_ref())?;
    let name = s.use_cases.put_rule(&b).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_rule(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::rule_query(&query(&uri)?)?;
    s.use_cases.delete_rule(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_rule(State(s): As, uri: Uri) -> ApiResult<Json<Rule>> {
    let name = dto::rule_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_rule(&name).await?))
}

pub async fn evaluate_rules(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let names = dto::evaluate_body(body(&raw).as_ref())?;
    s.use_cases.evaluate_rules(&names).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_resources(State(s): As, uri: Uri) -> ApiResult<Json<ResourceList>> {
    let kind = dto::resources_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.list_resources(&kind).await?))
}

pub async fn get_resource(State(s): As, uri: Uri) -> ApiResult<Json<Resource>> {
    let (kind, id) = dto::resource_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_resource(&kind, &id).await?))
}
