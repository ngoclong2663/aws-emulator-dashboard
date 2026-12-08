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

use super::{StepFunctionsState, dto};
use crate::domain::{Execution, Machine, StartResult, TestStateResult};

type ApiResult<T> = Result<T, AppError>;
type As = State<StepFunctionsState>;

fn query(uri: &Uri) -> ApiResult<Value> {
    zod::query_of(uri)
}

pub async fn list_machines(State(s): As) -> ApiResult<Json<Value>> {
    let machines = s.use_cases.list_machines().await?;
    Ok(Json(json!({ "machines": machines })))
}

pub async fn put_machine(State(s): As, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::machine(body(&raw).as_ref())?;
    let arn = s.use_cases.put_machine(&input).await?;
    Ok(Json(json!({ "arn": arn })))
}

pub async fn delete_machine(State(s): As, uri: Uri) -> ApiResult<StatusCode> {
    let arn = dto::machine_query(&query(&uri)?)?;
    s.use_cases.delete_machine(&arn).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_machine(State(s): As, uri: Uri) -> ApiResult<Json<Machine>> {
    let arn = dto::machine_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_machine(&arn).await?))
}

pub async fn start_execution(State(s): As, raw: Bytes) -> ApiResult<Json<StartResult>> {
    let input = dto::start(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.start_execution(&input).await?))
}

pub async fn get_execution(State(s): As, uri: Uri) -> ApiResult<Json<Execution>> {
    let arn = dto::execution_query(&query(&uri)?)?;
    Ok(Json(s.use_cases.get_execution(&arn).await?))
}

pub async fn stop_execution(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let input = dto::stop(body(&raw).as_ref())?;
    s.use_cases.stop_execution(&input).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn redrive_execution(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let arn = dto::redrive(body(&raw).as_ref())?;
    s.use_cases.redrive_execution(&arn).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn send_token(State(s): As, raw: Bytes) -> ApiResult<StatusCode> {
    let input = dto::token(body(&raw).as_ref())?;
    s.use_cases.send_token(&input).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn test_state(State(s): As, raw: Bytes) -> ApiResult<Json<TestStateResult>> {
    let input = dto::test_state(body(&raw).as_ref())?;
    Ok(Json(s.use_cases.test_state(&input).await?))
}
