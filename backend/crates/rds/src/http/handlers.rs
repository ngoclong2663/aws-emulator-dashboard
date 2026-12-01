use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{RdsState, dto::*};
use crate::domain::{Action, ClusterDetails, Databases, InstanceDetails, Options};

type ApiResult<T> = Result<T, AppError>;
type Rds = State<RdsState>;

const DONE: StatusCode = StatusCode::NO_CONTENT;

fn created(id: String) -> Response {
    (StatusCode::CREATED, Json(json!({ "id": id }))).into_response()
}

pub async fn list_databases(
    State(s): Rds,
    ValidatedQuery(q): ValidatedQuery<VpcQuery>,
) -> ApiResult<Json<Databases>> {
    let vpc = q.vpc.unwrap_or_default();
    Ok(Json(s.use_cases.list_databases(&vpc).await?))
}

pub async fn get_instance(
    State(s): Rds,
    Path(id): Path<String>,
) -> ApiResult<Json<InstanceDetails>> {
    Ok(Json(s.use_cases.get_instance(&id).await?))
}

/// File names have slashes, so they travel as `?file=`.
pub async fn get_log(
    State(s): Rds,
    Path(id): Path<String>,
    ValidatedQuery(q): ValidatedQuery<FileQuery>,
) -> ApiResult<Json<Value>> {
    let text = s.use_cases.get_log(&id, &q.file).await?;
    Ok(Json(json!({ "text": text })))
}

pub async fn get_cluster(State(s): Rds, Path(id): Path<String>) -> ApiResult<Json<ClusterDetails>> {
    Ok(Json(s.use_cases.get_cluster(&id).await?))
}

pub async fn list_snapshots(State(s): Rds) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_snapshots().await?;
    Ok(Json(json!({ "snapshots": found })))
}

pub async fn list_subnet_groups(State(s): Rds) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_subnet_groups().await?;
    Ok(Json(json!({ "subnetGroups": found })))
}

pub async fn list_parameter_groups(State(s): Rds) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_parameter_groups().await?;
    Ok(Json(json!({ "parameterGroups": found })))
}

pub async fn list_parameters(State(s): Rds, Path(name): Path<String>) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_parameters(&name).await?;
    Ok(Json(json!({ "parameters": found })))
}

pub async fn list_options(
    State(s): Rds,
    ValidatedQuery(q): ValidatedQuery<OptionsQuery>,
) -> ApiResult<Json<Options>> {
    let found = s.use_cases.list_options(&q.engine, q.version.as_deref());
    Ok(Json(found.await?))
}

pub async fn create_database(
    State(s): Rds,
    ValidatedJson(body): ValidatedJson<CreateDatabaseRequest>,
) -> ApiResult<Response> {
    Ok(created(s.use_cases.create_database(body.into()).await?))
}

pub async fn modify_instance(
    State(s): Rds,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<ModifyRequest>,
) -> ApiResult<StatusCode> {
    s.use_cases.modify_instance(&id, &body.into()).await?;
    Ok(DONE)
}

pub async fn run_action(
    State(s): Rds,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<ActionRequest>,
) -> ApiResult<StatusCode> {
    let action = match body.action.as_str() {
        "start" => Action::Start,
        "stop" => Action::Stop,
        "reboot" => Action::Reboot,
        _ => return Err(AppError::field("action", "Choose start, stop or reboot")),
    };
    s.use_cases.run_action(&id, action).await?;
    Ok(DONE)
}

/// Takes a final snapshot (`?finalSnapshot=`), or skips it (`?skipFinalSnapshot=true`).
pub async fn delete_instance(
    State(s): Rds,
    Path(id): Path<String>,
    ValidatedQuery(q): ValidatedQuery<DeleteQuery>,
) -> ApiResult<StatusCode> {
    let name = q.final_snapshot.as_deref().map(lowered);
    s.use_cases
        .delete_instance(&id, name.as_deref(), q.skip_final_snapshot.is_true())
        .await?;
    Ok(DONE)
}

pub async fn create_snapshot(
    State(s): Rds,
    ValidatedJson(body): ValidatedJson<CreateSnapshotRequest>,
) -> ApiResult<Response> {
    let (database, id) = (lowered(&body.database_id), lowered(&body.id));
    s.use_cases.create_snapshot(&database, &id).await?;
    Ok(created(id))
}

/// Identifiers may have a colon, so they travel as `?id=`.
pub async fn delete_snapshot(
    State(s): Rds,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
) -> ApiResult<StatusCode> {
    s.use_cases.delete_snapshot(&q.id).await?;
    Ok(DONE)
}

pub async fn restore_snapshot(
    State(s): Rds,
    ValidatedJson(body): ValidatedJson<RestoreRequest>,
) -> ApiResult<Response> {
    Ok(created(s.use_cases.restore_snapshot(body.into()).await?))
}
