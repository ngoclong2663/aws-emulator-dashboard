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

use super::{ApiGatewayState, dto};
use crate::domain::{HttpApi, RequestResult, RestApi, Usage};

type ApiResult<T> = Result<T, AppError>;
type As = State<ApiGatewayState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_apis(State(s): As) -> ApiResult<Json<Value>> {
    let apis = s.use_cases.list_apis().await?;
    Ok(Json(json!({ "apis": apis })))
}

pub async fn get_http_api(State(s): As, uri: Uri) -> ApiResult<Json<HttpApi>> {
    let id = dto::api_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_http_api(&id).await?))
}

pub async fn put_http_api(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::http_api(body(&raw).as_ref())?;
    let id = s.use_cases.put_http_api(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_http_api(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::api_query(&query(&uri)?)?;
    s.use_cases.delete_http_api(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_route(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::route(body(&raw).as_ref())?;
    let id = s.use_cases.put_route(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_route(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (api, id) = dto::child_query(&query(&uri)?, "a route")?;
    s.use_cases.delete_route(&api, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_integration(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::integration(body(&raw).as_ref())?;
    let id = s.use_cases.put_integration(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_integration(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (api, id) = dto::child_query(&query(&uri)?, "an integration")?;
    s.use_cases.delete_integration(&api, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_authorizer(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::authorizer(body(&raw).as_ref())?;
    let id = s.use_cases.put_authorizer(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_authorizer(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (api, id) = dto::child_query(&query(&uri)?, "an authorizer")?;
    s.use_cases.delete_authorizer(&api, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_http_stage(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::http_stage(body(&raw).as_ref())?;
    s.use_cases.put_http_stage(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_http_stage(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (api, name) = dto::stage_query(&query(&uri)?)?;
    s.use_cases.delete_http_stage(&api, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_rest_api(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::api_query(&query(&uri)?)?;
    s.use_cases.delete_rest_api(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_rest_api(State(s): As, uri: Uri) -> ApiResult<Json<RestApi>> {
    let id = dto::api_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_rest_api(&id).await?))
}

pub async fn put_rest_stage(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::rest_stage(body(&raw).as_ref())?;
    s.use_cases.put_rest_stage(&input).await?;
    Ok(Json(json!({ "stage": input.stage })))
}

pub async fn send_request(State(s): As, raw: Bytes) -> ApiResult<Json<RequestResult>> {
    let input = dto::request(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.send_request(&input).await?))
}

pub async fn deploy(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::deploy(body(&raw).as_ref())?;
    let id = s.use_cases.deploy(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn allow_function(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::permission(body(&raw).as_ref())?;
    let (statement_id, source_arn) = s.use_cases.allow_function(&input).await?;
    Ok(Json(
        json!({ "statementId": statement_id, "sourceArn": source_arn }),
    ))
}

pub async fn list_keys(State(s): As) -> ApiResult<Json<Value>> {
    let keys = s.use_cases.list_keys().await?;
    Ok(Json(json!({ "keys": keys })))
}

pub async fn key_value(State(s): As, uri: Uri) -> ApiResult<Json<Value>> {
    let id = dto::id_query(&query(&uri)?, "a key")?;
    let value = s.use_cases.key_value(&id).await?;
    Ok(Json(json!({ "id": id, "value": value })))
}

pub async fn put_key(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::key(body(&raw).as_ref())?;
    let id = s.use_cases.put_key(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_key(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::id_query(&query(&uri)?, "a key")?;
    s.use_cases.delete_key(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_plans(State(s): As) -> ApiResult<Json<Value>> {
    let plans = s.use_cases.list_plans().await?;
    Ok(Json(json!({ "plans": plans })))
}

pub async fn put_plan(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::usage_plan(body(&raw).as_ref())?;
    let id = s.use_cases.put_plan(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_plan(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::id_query(&query(&uri)?, "a usage plan")?;
    s.use_cases.delete_plan(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn plan_usage(State(s): As, uri: Uri) -> ApiResult<Json<Usage>> {
    let id = dto::id_query(&query(&uri)?, "a usage plan")?;
    Ok(Json(s.use_cases.plan_usage(&id).await?))
}
