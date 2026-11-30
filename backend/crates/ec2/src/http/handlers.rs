use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{NO_STORE, ValidatedJson, ValidatedQuery},
};

use super::{Ec2State, dto::*};
use crate::domain::{Images, InstanceDetails, TemplateDetails, TemplateLaunch};

type ApiResult<T> = Result<T, AppError>;
type Ec2 = State<Ec2State>;

fn launched(ids: Vec<String>) -> Response {
    (StatusCode::CREATED, Json(json!({ "ids": ids }))).into_response()
}

pub async fn list_instances(State(s): Ec2) -> ApiResult<Json<Value>> {
    let instances = s.use_cases.list_instances().await?;
    Ok(Json(json!({ "instances": instances })))
}

pub async fn launch(
    State(s): Ec2,
    ValidatedJson(body): ValidatedJson<LaunchRequest>,
) -> ApiResult<Response> {
    Ok(launched(s.use_cases.launch(body.into()).await?))
}

pub async fn run_action(
    State(s): Ec2,
    ValidatedJson(body): ValidatedJson<ActionRequest>,
) -> ApiResult<Json<Value>> {
    let changes = s.use_cases.run_action(body.action()?, &body.ids).await?;
    Ok(Json(json!({ "changes": changes })))
}

pub async fn get_instance(
    State(s): Ec2,
    Path(id): Path<String>,
) -> ApiResult<Json<InstanceDetails>> {
    Ok(Json(s.use_cases.get_instance(&id).await?))
}

/// Stopped instances only: INCORRECT_INSTANCE_STATE otherwise.
pub async fn change_type(
    State(s): Ec2,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<ChangeTypeRequest>,
) -> ApiResult<StatusCode> {
    s.use_cases.change_type(&id, &body.instance_type).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_console(State(s): Ec2, Path(id): Path<String>) -> ApiResult<Json<Value>> {
    let output = s.use_cases.get_console(&id).await?;
    Ok(Json(json!({ "output": output })))
}

pub async fn list_images(
    State(s): Ec2,
    ValidatedQuery(q): ValidatedQuery<ImagesQuery>,
) -> ApiResult<Json<Images>> {
    Ok(Json(s.use_cases.list_images(&q.search).await?))
}

pub async fn list_types(State(s): Ec2) -> ApiResult<Json<Value>> {
    Ok(Json(json!({ "types": s.use_cases.list_types().await? })))
}

pub async fn list_key_pairs(State(s): Ec2) -> ApiResult<Json<Value>> {
    let pairs = s.use_cases.list_key_pairs().await?;
    Ok(Json(json!({ "keyPairs": pairs })))
}

/// The answer holds the private key: never stored.
pub async fn create_key_pair(
    State(s): Ec2,
    ValidatedJson(body): ValidatedJson<CreateKeyPairRequest>,
) -> ApiResult<Response> {
    let ed25519 = body.kind == KeyTypeRequest::Ed25519;
    let pair = s
        .use_cases
        .create_key_pair(body.name.trim(), ed25519)
        .await?;
    Ok((StatusCode::CREATED, NO_STORE, Json(pair)).into_response())
}

/// Names can hold slashes, so they travel as `?name=`.
pub async fn delete_key_pair(
    State(s): Ec2,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
) -> ApiResult<StatusCode> {
    s.use_cases.delete_key_pair(&q.name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_templates(State(s): Ec2) -> ApiResult<Json<Value>> {
    let templates = s.use_cases.list_templates().await?;
    Ok(Json(json!({ "launchTemplates": templates })))
}

pub async fn get_template(
    State(s): Ec2,
    Path(id): Path<String>,
) -> ApiResult<Json<TemplateDetails>> {
    Ok(Json(s.use_cases.get_template(&id).await?))
}

pub async fn launch_from_template(
    State(s): Ec2,
    Path(id): Path<String>,
    ValidatedJson(body): ValidatedJson<TemplateLaunchRequest>,
) -> ApiResult<Response> {
    let ids = s
        .use_cases
        .launch_from_template(TemplateLaunch {
            template_id: id,
            version: body.version,
            count: body.count,
            subnet_id: body.subnet_id,
        })
        .await?;
    Ok(launched(ids))
}
