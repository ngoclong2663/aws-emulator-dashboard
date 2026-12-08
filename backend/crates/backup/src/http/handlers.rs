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

use super::{BackupState, dto};
use crate::domain::{Job, Plan, StartedJob, VaultDetail};

type ApiResult<T> = Result<T, AppError>;
type As = State<BackupState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_resources(State(s): As) -> ApiResult<Json<Value>> {
    let resources = s.use_cases.list_resources().await?;
    Ok(Json(json!({ "resources": resources })))
}

pub async fn list_vaults(State(s): As) -> ApiResult<Json<Value>> {
    let vaults = s.use_cases.list_vaults().await?;
    Ok(Json(json!({ "vaults": vaults })))
}

pub async fn put_vault(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let name = dto::vault_body(body(&raw).as_ref())?;
    let name = s.use_cases.put_vault(&name).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_vault(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::vault_query(&query(&uri)?)?;
    s.use_cases.delete_vault(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_vault(State(s): As, uri: Uri) -> ApiResult<Json<VaultDetail>> {
    let name = dto::vault_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_vault(&name).await?))
}

pub async fn lock_vault(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::lock_body(body(&raw).as_ref())?;
    let name = s.use_cases.lock_vault(&b).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_recovery_point(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (vault, arn) = dto::recovery_point_query(&query(&uri)?)?;
    s.use_cases.delete_recovery_point(&vault, &arn).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_plans(State(s): As) -> ApiResult<Json<Value>> {
    let plans = s.use_cases.list_plans().await?;
    Ok(Json(json!({ "plans": plans })))
}

pub async fn put_plan(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::plan_body(body(&raw).as_ref())?;
    let id = s.use_cases.put_plan(&b).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_plan(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::plan_query(&query(&uri)?)?;
    s.use_cases.delete_plan(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_plan(State(s): As, uri: Uri) -> ApiResult<Json<Plan>> {
    let id = dto::plan_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_plan(&id).await?))
}

pub async fn put_selection(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::selection_body(body(&raw).as_ref())?;
    let id = s.use_cases.put_selection(&b).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_selection(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (plan_id, id) = dto::selection_query(&query(&uri)?)?;
    s.use_cases.delete_selection(&plan_id, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_jobs(State(s): As, uri: Uri) -> ApiResult<Json<Value>> {
    let kind = dto::jobs_query(&query(&uri)?)?;
    let jobs = s.use_cases.list_jobs(&kind).await?;
    Ok(Json(json!({ "jobs": jobs })))
}

pub async fn get_job(State(s): As, uri: Uri) -> ApiResult<Json<Job>> {
    let (kind, id) = dto::job_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_job(&kind, &id).await?))
}

pub async fn start_backup(State(s): As, raw: Bytes) -> ApiResult<Json<StartedJob>> {
    let b = dto::backup_job_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.start_backup(&b).await?))
}

pub async fn start_restore(State(s): As, raw: Bytes) -> ApiResult<Json<StartedJob>> {
    let b = dto::restore_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.start_restore(&b).await?))
}

pub async fn start_copy(State(s): As, raw: Bytes) -> ApiResult<Json<StartedJob>> {
    let b = dto::copy_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.start_copy(&b).await?))
}
