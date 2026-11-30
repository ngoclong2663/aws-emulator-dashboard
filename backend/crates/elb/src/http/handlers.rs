use axum::{Json, extract::State};
use serde_json::{Value, json};
use shared::{error::AppError, extract::ValidatedQuery};

use super::{ElbState, dto::*};
use crate::domain::{LoadBalancerDetails, TargetGroupDetails};

type ApiResult<T> = Result<T, AppError>;
type Elb = State<ElbState>;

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
