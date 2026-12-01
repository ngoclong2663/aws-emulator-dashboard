use axum::{
    Json,
    extract::{Path, State},
};
use serde::Deserialize;
use serde_json::{Value, json};
use shared::{error::AppError, extract::ValidatedQuery};
use validator::Validate;

use super::RdsState;
use crate::domain::{ClusterDetails, Databases, InstanceDetails};

type ApiResult<T> = Result<T, AppError>;
type Rds = State<RdsState>;

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct VpcQuery {
    #[validate(length(min = 1, message = "Not a VPC ID"))]
    pub vpc: Option<String>,
}

#[derive(Deserialize, Validate)]
pub struct FileQuery {
    #[serde(default)]
    pub file: String,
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
