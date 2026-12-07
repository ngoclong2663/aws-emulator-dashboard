use axum::{Json, body::Bytes, extract::State, http::StatusCode, http::Uri};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::NO_STORE,
    zod::{self, body},
};

use super::{Route53State, dto};
use crate::domain::{ChangeStatus, CreatedId, HealthCheckDetails, TestResult, ZoneDetails};

type ApiResult<T> = Result<T, AppError>;
type Route53 = State<Route53State>;
/// For answers worked out per request: never stored by the browser or a proxy.
type NoStore<T> = ([(axum::http::HeaderName, &'static str); 1], Json<T>);

pub async fn list_zones(State(s): Route53) -> ApiResult<Json<Value>> {
    let zones = s.use_cases.list_zones().await?;
    Ok(Json(json!({ "zones": zones })))
}

pub async fn get_zone(State(s): Route53, uri: Uri) -> ApiResult<Json<ZoneDetails>> {
    let id = dto::zone_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_zone(&id).await?))
}

pub async fn test_record(State(s): Route53, raw: Bytes) -> ApiResult<NoStore<TestResult>> {
    let input = dto::test(body(&raw).as_ref())?;
    Ok((NO_STORE, Json(s.use_cases.test_record(&input).await?)))
}

pub async fn change_records(State(s): Route53, raw: Bytes) -> ApiResult<Json<ChangeStatus>> {
    let input = dto::change(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.change_records(&input).await?))
}

pub async fn list_health_checks(State(s): Route53) -> ApiResult<Json<Value>> {
    let checks = s.use_cases.list_health_checks().await?;
    Ok(Json(json!({ "healthChecks": checks })))
}

pub async fn get_health_check(State(s): Route53, uri: Uri) -> ApiResult<Json<HealthCheckDetails>> {
    let id = dto::health_check_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_health_check(&id).await?))
}

pub async fn create_health_check(
    State(s): Route53,
    raw: Bytes,
) -> ApiResult<(StatusCode, Json<CreatedId>)> {
    let input = dto::health_check(body(&raw).as_ref())?;
    let created = s.use_cases.create_health_check(&input).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn delete_health_check(State(s): Route53, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::health_check_query(&zod::query_of(&uri)?)?;
    s.use_cases.delete_health_check(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}
