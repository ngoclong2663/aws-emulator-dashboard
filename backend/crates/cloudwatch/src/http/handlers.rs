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

use super::{CloudWatchState, dto};
use crate::domain::AlarmDetails;

type ApiResult<T> = Result<T, AppError>;
type Cw = State<CloudWatchState>;

pub async fn list_metrics(State(s): Cw, uri: Uri) -> ApiResult<Json<Value>> {
    let namespace = dto::metrics_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.list_metrics(namespace.as_deref()).await?))
}

pub async fn metric_data(State(s): Cw, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::metric_data(body(&raw).as_ref())?;
    let points = s.use_cases.metric_data(&input).await?;
    Ok(Json(json!({ "points": points })))
}

pub async fn put_metric(State(s): Cw, raw: Bytes) -> ApiResult<Json<Value>> {
    let datum = dto::put_metric(body(&raw).as_ref())?;
    s.use_cases.put_metric(&datum).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn list_alarms(State(s): Cw) -> ApiResult<Json<Value>> {
    let alarms = s.use_cases.list_alarms().await?;
    Ok(Json(json!({ "alarms": alarms })))
}

pub async fn get_alarm(State(s): Cw, uri: Uri) -> ApiResult<Json<AlarmDetails>> {
    let name = dto::alarm_query(&zod::query_of(&uri)?)?;
    Ok(Json(s.use_cases.get_alarm(&name).await?))
}

pub async fn put_alarm(State(s): Cw, raw: Bytes) -> ApiResult<Json<Value>> {
    let input = dto::alarm(body(&raw).as_ref())?;
    s.use_cases.put_alarm(&input).await?;
    Ok(Json(json!({ "name": input.name })))
}

pub async fn delete_alarm(State(s): Cw, uri: Uri) -> ApiResult<StatusCode> {
    let name = dto::alarm_query(&zod::query_of(&uri)?)?;
    s.use_cases.delete_alarm(&name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_alarm_state(State(s): Cw, raw: Bytes) -> ApiResult<Json<Value>> {
    let change = dto::alarm_state(body(&raw).as_ref())?;
    s.use_cases.set_alarm_state(&change).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn list_dashboards(State(s): Cw) -> ApiResult<Json<Value>> {
    let dashboards = s.use_cases.list_dashboards().await?;
    Ok(Json(json!({ "dashboards": dashboards })))
}
