use axum::{Json, body::Bytes, extract::State, http::StatusCode, http::Uri};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::NO_STORE,
    zod::{self, body},
};

use super::{CloudFrontState, dto};
use crate::domain::{DistributionDetails, FunctionTest, Invalidation, RequestResult, UpdateResult};

type ApiResult<T> = Result<T, AppError>;
type CloudFront = State<CloudFrontState>;
/// For answers made per request: never stored by the browser or a proxy.
type NoStore<T> = ([(axum::http::HeaderName, &'static str); 1], Json<T>);

pub async fn list_distributions(State(s): CloudFront) -> ApiResult<Json<Value>> {
    let all = s.use_cases.list_distributions().await?;
    Ok(Json(json!({ "distributions": all })))
}

pub async fn get_distribution(
    State(s): CloudFront,
    uri: Uri,
) -> ApiResult<Json<DistributionDetails>> {
    let id = dto::distribution_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_distribution(&id).await?))
}

pub async fn update_distribution(
    State(s): CloudFront,
    raw: Bytes,
) -> ApiResult<Json<UpdateResult>> {
    let input = dto::update(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.update_distribution(&input).await?))
}

pub async fn request_through(
    State(s): CloudFront,
    raw: Bytes,
) -> ApiResult<NoStore<RequestResult>> {
    let (id, path) = dto::request(body(&raw).as_ref())?;
    Ok((
        NO_STORE,
        Json(s.use_cases.request_through(&id, &path).await?),
    ))
}

pub async fn create_invalidation(
    State(s): CloudFront,
    raw: Bytes,
) -> ApiResult<(StatusCode, Json<Invalidation>)> {
    let (id, paths) = dto::invalidation(body(&raw).as_ref())?;
    let made = s.use_cases.create_invalidation(&id, &paths).await?;
    Ok((StatusCode::CREATED, Json(made)))
}

pub async fn test_function(State(s): CloudFront, raw: Bytes) -> ApiResult<NoStore<FunctionTest>> {
    let input = dto::function_test(body(&raw).as_ref())?;
    Ok((NO_STORE, Json(s.use_cases.test_function(&input).await?)))
}
