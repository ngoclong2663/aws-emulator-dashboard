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

use super::{AutoScalingState, dto};
use crate::domain::GroupDetails;

type ApiResult<T> = Result<T, AppError>;
type As = State<AutoScalingState>;

pub async fn list_groups(State(s): As) -> ApiResult<Json<Value>> {
    let groups = s.use_cases.list_groups().await?;
    Ok(Json(json!({ "groups": groups })))
}

pub async fn get_group(State(s): As, uri: Uri) -> ApiResult<Json<GroupDetails>> {
    let name = dto::group_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_group(&name).await?))
}

pub async fn put_group(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::group(body(&raw).as_ref())?;
    s.use_cases.put_group(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_group(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (name, force) = dto::group_delete(&zod::query_of(&uri)?)?;
    s.use_cases.delete_group(&name, force).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_capacity(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (name, desired) = dto::capacity(body(&raw).as_ref())?;
    s.use_cases.set_capacity(&name, desired).await?;
    Ok(Json(json!({ "desired": desired })))
}

pub async fn set_processes(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (name, processes, suspend) = dto::processes(body(&raw).as_ref())?;
    s.use_cases
        .set_processes(&name, &processes, suspend)
        .await?;
    Ok(Json(json!({ "suspended": suspend })))
}

pub async fn start_refresh(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::refresh(body(&raw).as_ref())?;
    let id = s.use_cases.start_refresh(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn cancel_refresh(State(s): As, uri: Uri) -> ApiResult<Json<Value>> {
    let name = dto::group_query(&zod::query_of(&uri)?)?;
    let id = s.use_cases.cancel_refresh(&name).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn set_health(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (id, healthy) = dto::instance_flag(body(&raw).as_ref(), "healthy")?;
    s.use_cases.set_health(&id, healthy).await?;
    Ok(Json(json!({ "instanceId": id })))
}

pub async fn terminate_instance(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (id, decrement) = dto::instance_flag(body(&raw).as_ref(), "decrement")?;
    s.use_cases.terminate_instance(&id, decrement).await?;
    Ok(Json(json!({ "instanceId": id })))
}

pub async fn standby(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::standby(body(&raw).as_ref())?;
    s.use_cases.standby(&input).await?;
    Ok(Json(json!({ "instanceIds": input.instance_ids })))
}

pub async fn put_policy(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::policy(body(&raw).as_ref())?;
    let arn = s.use_cases.put_policy(&input).await?;
    Ok(Json(json!({ "name": input.name, "arn": arn })))
}

pub async fn delete_policy(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (group, name) = dto::child_query(&zod::query_of(&uri)?, "policy")?;
    s.use_cases.delete_policy(&group, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn execute_policy(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::execute(body(&raw).as_ref())?;
    s.use_cases.execute_policy(&input).await?;
    Ok(Json(json!({ "policy": input.policy })))
}

pub async fn put_scheduled(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::scheduled(body(&raw).as_ref())?;
    s.use_cases.put_scheduled(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_scheduled(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (group, name) = dto::child_query(&zod::query_of(&uri)?, "scheduled action")?;
    s.use_cases.delete_scheduled(&group, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_hook(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::hook(body(&raw).as_ref())?;
    s.use_cases.put_hook(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_hook(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (group, name) = dto::child_query(&zod::query_of(&uri)?, "hook")?;
    s.use_cases.delete_hook(&group, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn complete_hook(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::complete_hook(body(&raw).as_ref())?;
    s.use_cases.complete_hook(&input).await?;
    Ok(Json(json!({ "instanceId": input.instance_id })))
}
