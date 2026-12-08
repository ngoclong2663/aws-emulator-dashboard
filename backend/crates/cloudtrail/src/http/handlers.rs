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

use super::{CloudTrailState, dto};
use crate::domain::{Event, EventPage, PolicyResult, Trail};

type ApiResult<T> = Result<T, AppError>;
type As = State<CloudTrailState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_events(State(s): As, uri: Uri) -> ApiResult<Json<EventPage>> {
    let q = dto::events_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.list_events(&q).await?))
}

pub async fn get_event(State(s): As, uri: Uri) -> ApiResult<Json<Event>> {
    let id = dto::event_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_event(&id).await?))
}

pub async fn list_trails(State(s): As) -> ApiResult<Json<Value>> {
    let trails = s.use_cases.list_trails().await?;
    Ok(Json(json!({ "trails": trails })))
}

pub async fn put_trail(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let b = dto::trail_body(body(&raw).as_ref())?;
    let (name, arn) = s.use_cases.put_trail(&b).await?;
    Ok(Json(json!({ "name": name, "arn": arn })))
}

pub async fn delete_trail(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::trail_query(&query(&uri)?)?;
    s.use_cases.delete_trail(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_trail(State(s): As, uri: Uri) -> ApiResult<Json<Trail>> {
    let name = dto::trail_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_trail(&name).await?))
}

pub async fn set_logging(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let (name, on) = dto::logging_body(body(&raw).as_ref())?;
    s.use_cases.set_logging(&name, on).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_selectors(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let b = dto::selectors_body(body(&raw).as_ref())?;
    s.use_cases.put_selectors(&b).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_bucket_policy(State(s): As, raw: Bytes) -> ApiResult<Json<PolicyResult>> {
    let b = dto::bucket_policy_body(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.add_bucket_policy(&b).await?))
}
