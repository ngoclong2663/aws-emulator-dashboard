use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};

use super::{VpcState, dto::*};
use crate::domain::{DeleteStep, Direction, Topology};

type ApiResult<T> = Result<T, AppError>;
type Vpcs = State<VpcState>;

fn created(id: String) -> Response {
    (StatusCode::CREATED, Json(json!({ "id": id }))).into_response()
}

pub async fn list_vpcs(State(s): Vpcs) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "vpcs": s.use_cases.list_vpcs().await? })))
}

pub async fn list_zones(State(s): Vpcs) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "zones": s.use_cases.list_zones().await? })))
}

pub async fn create_vpc(
    State(s): Vpcs,
    ValidatedJson(body): ValidatedJson<CreateVpcRequest>,
) -> ApiResult<Response> {
    let three_tier = body.template == TemplateRequest::ThreeTier;
    let id = s
        .use_cases
        .create_vpc(body.name.trim(), &body.cidr, three_tier)
        .await?;
    Ok(created(id))
}

pub async fn get_topology(State(s): Vpcs, Path(id): Path<String>) -> ApiResult<Json<Topology>> {
    Ok(Json(s.use_cases.get_topology(&id).await?))
}

/// Deletes the next layer of the VPC: call again until `done`.
pub async fn delete_next(State(s): Vpcs, Path(id): Path<String>) -> ApiResult<Json<DeleteStep>> {
    Ok(Json(s.use_cases.delete_next(&id).await?))
}

pub async fn create_subnet(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateSubnetRequest>,
) -> ApiResult<Response> {
    Ok(created(s.use_cases.create_subnet(&id, body.into()).await?))
}

pub async fn create_route_table(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<NameRequest>,
) -> ApiResult<Response> {
    Ok(created(
        s.use_cases
            .create_route_table(&id, body.name.trim())
            .await?,
    ))
}

pub async fn create_internet_gateway(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<NameRequest>,
) -> ApiResult<Response> {
    Ok(created(
        s.use_cases
            .create_internet_gateway(&id, body.name.trim())
            .await?,
    ))
}

pub async fn create_group(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateGroupRequest>,
) -> ApiResult<Response> {
    Ok(created(
        s.use_cases
            .create_group(&id, body.name.trim(), body.description.trim())
            .await?,
    ))
}

pub async fn delete_subnet(State(s): Vpcs, Path(id): Path<String>) -> ApiResult<StatusCode> {
    s.use_cases.delete_subnet(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_route_table(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<SetRouteTableRequest>,
) -> ApiResult<StatusCode> {
    let table = body.route_table_id.flatten();
    s.use_cases.set_route_table(&id, table.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_route_table(State(s): Vpcs, Path(id): Path<String>) -> ApiResult<StatusCode> {
    s.use_cases.delete_route_table(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_route(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateRouteRequest>,
) -> ApiResult<StatusCode> {
    s.use_cases
        .create_route(&id, &body.destination, &body.target)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Destinations contain a slash, so they travel as `?destination=`.
pub async fn delete_route(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedQuery(q): ValidatedQuery<DestinationQuery>,
) -> ApiResult<StatusCode> {
    s.use_cases.delete_route(&id, &q.destination).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_group(State(s): Vpcs, Path(id): Path<String>) -> ApiResult<StatusCode> {
    s.use_cases.delete_group(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_rule(
    State(s): Vpcs,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateRuleRequest>,
) -> ApiResult<Response> {
    Ok(created(s.use_cases.create_rule(&id, body.into()).await?))
}

pub async fn delete_rule(
    State(s): Vpcs,
    Path((id, rule_id)): Path<(String, String)>,
    ValidatedQuery(q): ValidatedQuery<DirectionQuery>,
) -> ApiResult<StatusCode> {
    let direction = q.direction.map_or(Direction::Inbound, Into::into);
    s.use_cases.delete_rule(&id, &rule_id, direction).await?;
    Ok(StatusCode::NO_CONTENT)
}
