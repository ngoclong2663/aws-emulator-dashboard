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

use super::{CognitoState, dto};
use crate::domain::{CredentialsResult, IdentityPool, SignInResult, UserPool};

type ApiResult<T> = Result<T, AppError>;
type As = State<CognitoState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_pools(State(s): As) -> ApiResult<Json<Value>> {
    let pools = s.use_cases.list_pools().await?;
    Ok(Json(json!({ "pools": pools })))
}

pub async fn put_pool(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::user_pool(body(&raw).as_ref())?;
    let id = s.use_cases.put_user_pool(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_pool(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::pool_query(&query(&uri)?)?;
    s.use_cases.delete_user_pool(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_pool(State(s): As, uri: Uri) -> ApiResult<Json<UserPool>> {
    let id = dto::pool_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_pool(&id).await?))
}

pub async fn list_users(State(s): As, uri: Uri) -> ApiResult<Json<Value>> {
    let (pool, filter) = dto::users_query(&query(&uri)?)?;
    let users = s.use_cases.list_users(&pool, &filter).await?;
    Ok(Json(json!({ "users": users })))
}

pub async fn put_user(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::user(body(&raw).as_ref())?;
    let username = s.use_cases.put_user(&input).await?;
    Ok(Json(json!({ "username": username })))
}

pub async fn delete_user(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (pool, username) = dto::user_delete(&query(&uri)?)?;
    s.use_cases.delete_user(&pool, &username).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn user_action(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let input = dto::user_action(body(&raw).as_ref())?;
    s.use_cases.user_action(&input).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn sign_in(State(s): As, raw: Bytes) -> ApiResult<Json<SignInResult>> {
    let input = dto::sign_in(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.sign_in(&input).await?))
}

pub async fn credentials(State(s): As, raw: Bytes) -> ApiResult<Json<CredentialsResult>> {
    let input = dto::credentials(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.get_credentials(&input).await?))
}

pub async fn list_identity_pools(State(s): As) -> ApiResult<Json<Value>> {
    let pools = s.use_cases.list_identity_pools().await?;
    Ok(Json(json!({ "pools": pools })))
}

pub async fn put_identity_pool(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::identity_pool(body(&raw).as_ref())?;
    let id = s.use_cases.put_identity_pool(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_identity_pool(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let id = dto::identity_pool_query(&query(&uri)?)?;
    s.use_cases.delete_identity_pool(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_identity_pool(State(s): As, uri: Uri) -> ApiResult<Json<IdentityPool>> {
    let id = dto::identity_pool_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_identity_pool(&id).await?))
}

pub async fn put_client(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::client(body(&raw).as_ref())?;
    let id = s.use_cases.put_client(&input).await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn delete_client(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (pool, id) = dto::client_delete(&query(&uri)?)?;
    s.use_cases.delete_client(&pool, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_group(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::group(body(&raw).as_ref())?;
    let name = s.use_cases.put_group(&input).await?;
    Ok(Json(json!({ "name": name })))
}

pub async fn delete_group(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (pool, name) = dto::group_delete(&query(&uri)?)?;
    s.use_cases.delete_group(&pool, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_domain(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (pool, domain) = dto::domain(body(&raw).as_ref())?;
    let (domain, token_url) = s.use_cases.put_domain(&pool, &domain).await?;
    Ok(Json(json!({ "domain": domain, "tokenUrl": token_url })))
}

pub async fn delete_domain(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (pool, domain) = dto::domain(Some(&query(&uri)?))?;
    s.use_cases.delete_domain(&pool, &domain).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_resource_server(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::resource_server(body(&raw).as_ref())?;
    let identifier = s.use_cases.put_resource_server(&input).await?;
    Ok(Json(json!({ "identifier": identifier })))
}

pub async fn delete_resource_server(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let (pool, identifier) = dto::resource_server_delete(&query(&uri)?)?;
    s.use_cases
        .delete_resource_server(&pool, &identifier)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn allow_trigger(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let (pool, function) = dto::trigger_permission(body(&raw).as_ref())?;
    let (statement_id, source_arn) = s.use_cases.allow_trigger(&pool, &function).await?;
    Ok(Json(
        json!({ "statementId": statement_id, "sourceArn": source_arn }),
    ))
}
