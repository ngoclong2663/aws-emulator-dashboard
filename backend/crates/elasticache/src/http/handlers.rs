use axum::{
    Json,
    extract::{Path, State},
};
use serde::Deserialize;
use serde_json::{Value, json};
use shared::{error::AppError, extract::ValidatedQuery};
use validator::Validate;

use super::ElastiCacheState;
use crate::domain::{CacheDetails, Kind, Users};

type ApiResult<T> = Result<T, AppError>;
type Caches = State<ElastiCacheState>;

/// Absent means "any"; present but empty is an error, as in the Next.js API.
#[derive(Deserialize, Validate)]
pub struct VpcQuery {
    #[validate(length(min = 1, message = "Not a VPC ID"))]
    pub vpc: Option<String>,
}

pub async fn list_caches(
    State(s): Caches,
    ValidatedQuery(q): ValidatedQuery<VpcQuery>,
) -> ApiResult<Json<Value>> {
    let vpc = q.vpc.unwrap_or_default();
    let found = s.use_cases.list_caches(&vpc).await?;
    Ok(Json(json!({ "caches": found })))
}

pub async fn get_group(State(s): Caches, Path(id): Path<String>) -> ApiResult<Json<CacheDetails>> {
    Ok(Json(s.use_cases.get_cache(Kind::Group, &id).await?))
}

pub async fn get_cluster(
    State(s): Caches,
    Path(id): Path<String>,
) -> ApiResult<Json<CacheDetails>> {
    Ok(Json(s.use_cases.get_cache(Kind::Cluster, &id).await?))
}

pub async fn get_serverless(
    State(s): Caches,
    Path(id): Path<String>,
) -> ApiResult<Json<CacheDetails>> {
    Ok(Json(s.use_cases.get_cache(Kind::Serverless, &id).await?))
}

pub async fn list_snapshots(State(s): Caches) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_snapshots().await?;
    Ok(Json(json!({ "snapshots": found })))
}

pub async fn list_subnet_groups(State(s): Caches) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_subnet_groups().await?;
    Ok(Json(json!({ "subnetGroups": found })))
}

pub async fn list_parameter_groups(State(s): Caches) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_parameter_groups().await?;
    Ok(Json(json!({ "parameterGroups": found })))
}

pub async fn list_parameters(State(s): Caches, Path(name): Path<String>) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_parameters(&name).await?;
    Ok(Json(json!({ "parameters": found })))
}

/// With their groups.
pub async fn list_users(State(s): Caches) -> ApiResult<Json<Users>> {
    Ok(Json(s.use_cases.list_users().await?))
}
