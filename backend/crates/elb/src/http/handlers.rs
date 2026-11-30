use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{ElbState, dto::*};
use crate::domain::{LoadBalancerDetails, NewTarget, TargetGroupDetails};

type ApiResult<T> = Result<T, AppError>;
type Elb = State<ElbState>;
type Arn = ValidatedQuery<ArnQuery>;

const DONE: StatusCode = StatusCode::NO_CONTENT;

fn created(arn: String) -> Response {
    (StatusCode::CREATED, Json(json!({ "arn": arn }))).into_response()
}

pub async fn list_load_balancers(
    State(s): Elb,
    ValidatedQuery(q): ValidatedQuery<FilterQuery>,
) -> ApiResult<Json<Value>> {
    let vpc = q.vpc.unwrap_or_default();
    let found = s.use_cases.list_load_balancers(&vpc).await?;
    Ok(Json(json!({ "loadBalancers": found })))
}

pub async fn get_load_balancer(
    State(s): Elb,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
) -> ApiResult<Json<LoadBalancerDetails>> {
    Ok(Json(s.use_cases.get_load_balancer(&q.arn).await?))
}

pub async fn list_target_groups(
    State(s): Elb,
    ValidatedQuery(q): ValidatedQuery<FilterQuery>,
) -> ApiResult<Json<Value>> {
    let (vpc, instance) = (q.vpc.unwrap_or_default(), q.instance.unwrap_or_default());
    let found = s.use_cases.list_target_groups(&vpc, &instance).await?;
    Ok(Json(json!({ "targetGroups": found })))
}

pub async fn get_target_group(
    State(s): Elb,
    ValidatedQuery(q): ValidatedQuery<ArnQuery>,
) -> ApiResult<Json<TargetGroupDetails>> {
    Ok(Json(s.use_cases.get_target_group(&q.arn).await?))
}

pub async fn create_load_balancer(
    State(s): Elb,
    ValidatedJson(body): ValidatedJson<CreateLoadBalancerRequest>,
) -> ApiResult<Response> {
    Ok(created(
        s.use_cases.create_load_balancer(&body.into()).await?,
    ))
}

pub async fn delete_load_balancer(State(s): Elb, ValidatedQuery(q): Arn) -> ApiResult<StatusCode> {
    s.use_cases.delete_load_balancer(&q.arn).await?;
    Ok(DONE)
}

pub async fn set_protection(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<ProtectionRequest>,
) -> ApiResult<StatusCode> {
    let enabled = body.enabled.unwrap_or_default();
    s.use_cases.set_protection(&q.arn, enabled).await?;
    Ok(DONE)
}

pub async fn create_listener(
    State(s): Elb,
    ValidatedJson(body): ValidatedJson<CreateListenerRequest>,
) -> ApiResult<Response> {
    let arn = s
        .use_cases
        .create_listener(
            &body.load_balancer_arn,
            body.port.unwrap_or_default(),
            &body.action.into(),
        )
        .await?;
    Ok(created(arn))
}

/// Its port and default action. The other rules stay.
pub async fn update_listener(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<UpdateListenerRequest>,
) -> ApiResult<StatusCode> {
    s.use_cases
        .update_listener(&q.arn, body.port.unwrap_or_default(), &body.action.into())
        .await?;
    Ok(DONE)
}

pub async fn delete_listener(State(s): Elb, ValidatedQuery(q): Arn) -> ApiResult<StatusCode> {
    s.use_cases.delete_listener(&q.arn).await?;
    Ok(DONE)
}

pub async fn create_target_group(
    State(s): Elb,
    ValidatedJson(body): ValidatedJson<CreateTargetGroupRequest>,
) -> ApiResult<Response> {
    Ok(created(
        s.use_cases.create_target_group(&body.into()).await?,
    ))
}

/// Its health check: the rest of a target group can't change.
pub async fn update_health_check(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<HealthCheckRequest>,
) -> ApiResult<StatusCode> {
    s.use_cases
        .update_health_check(&q.arn, &body.into())
        .await?;
    Ok(DONE)
}

pub async fn delete_target_group(State(s): Elb, ValidatedQuery(q): Arn) -> ApiResult<StatusCode> {
    s.use_cases.delete_target_group(&q.arn).await?;
    Ok(DONE)
}

pub async fn register_targets(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<TargetsRequest>,
) -> ApiResult<StatusCode> {
    let targets: Vec<NewTarget> = body.into();
    s.use_cases.register_targets(&q.arn, &targets).await?;
    Ok(DONE)
}

pub async fn deregister_targets(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<TargetsRequest>,
) -> ApiResult<StatusCode> {
    let targets: Vec<NewTarget> = body.into();
    s.use_cases.deregister_targets(&q.arn, &targets).await?;
    Ok(DONE)
}

pub async fn create_rule(
    State(s): Elb,
    ValidatedJson(body): ValidatedJson<CreateRuleRequest>,
) -> ApiResult<Response> {
    let conditions = to_conditions(body.conditions);
    let arn = s
        .use_cases
        .create_rule(
            &body.listener_arn,
            body.priority,
            &conditions,
            &body.action.into(),
        )
        .await?;
    Ok(created(arn))
}

/// Its conditions and action. Its priority changes with the order.
pub async fn update_rule(
    State(s): Elb,
    ValidatedQuery(q): Arn,
    ValidatedJson(body): ValidatedJson<UpdateRuleRequest>,
) -> ApiResult<StatusCode> {
    let conditions = to_conditions(body.conditions);
    s.use_cases
        .update_rule(&q.arn, &conditions, &body.action.into())
        .await?;
    Ok(DONE)
}

pub async fn delete_rule(State(s): Elb, ValidatedQuery(q): Arn) -> ApiResult<StatusCode> {
    s.use_cases.delete_rule(&q.arn).await?;
    Ok(DONE)
}

pub async fn set_order(
    State(s): Elb,
    ValidatedQuery(q): ValidatedQuery<ListenerQuery>,
    ValidatedJson(body): ValidatedJson<OrderRequest>,
) -> ApiResult<StatusCode> {
    let order = body.order.unwrap_or_default();
    s.use_cases.set_order(&q.listener, &order).await?;
    Ok(DONE)
}
