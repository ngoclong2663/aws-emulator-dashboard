use axum::{
    Json,
    extract::State,
    http::{HeaderName, header},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{
    EventsState,
    dto::{EventRequest, RuleInputQuery, RuleQuery, RulesQuery, ScheduleQuery, SchedulesQuery},
};
use crate::domain::{Event, Input, RuleDetails, ScheduleDetails};

type ApiResult<T> = Result<T, AppError>;
type Events = State<EventsState>;
/// For responses that may carry secret values: never stored by the browser or a proxy.
type NoStore<T> = ([(HeaderName, &'static str); 1], Json<T>);

const NO_STORE: [(HeaderName, &str); 1] = [(header::CACHE_CONTROL, "no-store")];

pub async fn list_buses(State(s): Events) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_buses().await?;
    Ok(Json(json!({ "buses": found })))
}

pub async fn list_rules(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<RulesQuery>,
) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_rules(q.bus.as_deref()).await?;
    Ok(Json(json!({ "rules": found })))
}

pub async fn get_rule(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<RuleQuery>,
) -> ApiResult<Json<RuleDetails>> {
    Ok(Json(s.use_cases.get_rule(&q.bus, &q.name).await?))
}

pub async fn get_rule_input(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<RuleInputQuery>,
) -> ApiResult<NoStore<Input>> {
    let cases = &s.use_cases;
    let found = cases.get_rule_input(&q.bus, &q.name, &q.target).await?;
    Ok((NO_STORE, Json(found)))
}

pub async fn list_archives(State(s): Events) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_archives().await?;
    Ok(Json(json!({ "archives": found })))
}

pub async fn match_event(
    State(s): Events,
    ValidatedJson(body): ValidatedJson<EventRequest>,
) -> ApiResult<Json<Value>> {
    let found = s.use_cases.match_event(&Event::from(body)).await?;
    Ok(Json(json!({ "rules": found })))
}

pub async fn send_event(
    State(s): Events,
    ValidatedJson(body): ValidatedJson<EventRequest>,
) -> ApiResult<Json<Value>> {
    let id = s.use_cases.send_event(&Event::from(body)).await?;
    Ok(Json(json!({ "eventId": id })))
}

pub async fn list_schedules(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<SchedulesQuery>,
) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_schedules(q.group.as_deref()).await?;
    Ok(Json(json!({ "schedules": found })))
}

pub async fn get_schedule(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<ScheduleQuery>,
) -> ApiResult<Json<ScheduleDetails>> {
    Ok(Json(s.use_cases.get_schedule(&q.group, &q.name).await?))
}

pub async fn get_schedule_input(
    State(s): Events,
    ValidatedQuery(q): ValidatedQuery<ScheduleQuery>,
) -> ApiResult<NoStore<Input>> {
    let found = s.use_cases.get_schedule_input(&q.group, &q.name).await?;
    Ok((NO_STORE, Json(found)))
}
