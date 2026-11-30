use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{NO_STORE, ValidatedJson, ValidatedQuery},
};

use super::{SsmState, dto::*};
use crate::domain::{ParameterUpdate, PutParameter};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_parameters(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<ListParametersQuery>,
) -> ApiResult<Json<Value>> {
    let parameters: Vec<ParameterSummaryDto> = ssm
        .use_cases
        .list_parameters(&q.path, q.recursive.is_true())
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "parameters": parameters })))
}

pub async fn create_parameter(
    State(ssm): State<SsmState>,
    ValidatedJson(body): ValidatedJson<CreateParameterRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim().to_owned();
    let version = ssm
        .use_cases
        .create_parameter(PutParameter {
            name: name.clone(),
            kind: body.kind.as_str().into(),
            tier: body.tier.as_str().into(),
            value: body.value,
            description: Some(body.description).filter(|d| !d.is_empty()),
            tags: body.tags.into_iter().map(Into::into).collect(),
            overwrite: false,
        })
        .await?;
    let body = Json(json!({ "name": name, "version": version }));
    Ok((StatusCode::CREATED, body).into_response())
}

pub async fn delete_parameters(
    State(ssm): State<SsmState>,
    ValidatedJson(body): ValidatedJson<DeleteParametersRequest>,
) -> ApiResult<Json<Value>> {
    let (deleted, not_found) = ssm.use_cases.delete_parameters(&body.names).await?;
    Ok(Json(json!({ "deleted": deleted, "notFound": not_found })))
}

pub async fn get_parameter(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
) -> ApiResult<Json<ParameterDetailsDto>> {
    let (parameter, tags) = ssm.use_cases.get_parameter(&q.name).await?;
    Ok(Json(ParameterDetailsDto::new(parameter, tags)))
}

pub async fn update_parameter(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
    ValidatedJson(body): ValidatedJson<UpdateParameterRequest>,
) -> ApiResult<Json<Value>> {
    let update = ParameterUpdate {
        value: body.value,
        description: body.description,
        tier: body.tier.map(|t| t.as_str().to_owned()),
    };
    let version = ssm.use_cases.update_parameter(&q.name, update).await?;
    Ok(Json(json!({ "name": q.name, "version": version })))
}

pub async fn delete_parameter(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
) -> ApiResult<StatusCode> {
    ssm.use_cases.delete_parameter(&q.name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_value(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<ValueQuery>,
) -> ApiResult<Response> {
    let decrypt = q.decrypt.is_true();
    let value = ssm
        .use_cases
        .get_value(&q.name, &q.selector, decrypt)
        .await?;
    Ok((NO_STORE, Json(ParameterValueDto::new(value, decrypt))).into_response())
}

pub async fn get_history(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
) -> ApiResult<Response> {
    let versions: Vec<ParameterVersionDto> = ssm
        .use_cases
        .get_history(&q.name)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok((NO_STORE, Json(json!({ "versions": versions }))).into_response())
}

pub async fn label_version(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<NameQuery>,
    ValidatedJson(body): ValidatedJson<LabelVersionRequest>,
) -> ApiResult<Json<Value>> {
    let labels: Vec<String> = body.labels.iter().map(|l| l.trim().to_owned()).collect();
    let invalid = ssm
        .use_cases
        .label_version(&q.name, body.version, &labels)
        .await?;
    Ok(Json(json!({ "invalidLabels": invalid })))
}

/// Decrypted values: never stored.
pub async fn export_parameters(
    State(ssm): State<SsmState>,
    ValidatedQuery(q): ValidatedQuery<ExportQuery>,
) -> ApiResult<Response> {
    let export = ssm
        .use_cases
        .export_parameters(&q.path, q.format.into())
        .await?;
    Ok((NO_STORE, Json(ExportDto::from(export))).into_response())
}
