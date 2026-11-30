use axum::{
    Json,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    aws::iso_from_millis,
    error::AppError,
    extract::{NO_STORE, ValidatedJson, ValidatedQuery},
};

use super::{SecretsState, dto::*};
use crate::domain::{Deletion, NewSecret, SecretUpdate};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_secrets(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<ListSecretsQuery>,
) -> ApiResult<Json<Value>> {
    let list: Vec<SecretSummaryDto> = secrets
        .use_cases
        .list_secrets(q.include_deleted.is_true())
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "secrets": list })))
}

pub async fn create_secret(
    State(secrets): State<SecretsState>,
    ValidatedJson(body): ValidatedJson<CreateSecretRequest>,
) -> ApiResult<Response> {
    let (name, arn) = secrets
        .use_cases
        .create_secret(NewSecret {
            name: body.name.trim().to_owned(),
            description: Some(body.description).filter(|d| !d.is_empty()),
            value: body.value,
            tags: body.tags.into_iter().map(Into::into).collect(),
        })
        .await?;
    let body = Json(json!({ "name": name, "arn": arn }));
    Ok((StatusCode::CREATED, body).into_response())
}

pub async fn get_secret(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
) -> ApiResult<Json<SecretDetailsDto>> {
    Ok(Json(secrets.use_cases.get_secret(&q.id).await?.into()))
}

pub async fn update_secret(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
    ValidatedJson(body): ValidatedJson<UpdateSecretRequest>,
) -> ApiResult<StatusCode> {
    let update = SecretUpdate {
        description: body.description,
        tags: body
            .tags
            .map(|tags| tags.into_iter().map(Into::into).collect()),
    };
    secrets.use_cases.update_secret(&q.id, update).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_secret(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
    ValidatedJson(body): ValidatedJson<DeleteSecretRequest>,
) -> ApiResult<Json<Value>> {
    let deletion = if body.force {
        Deletion::Force
    } else {
        Deletion::RecoveryWindow {
            days: body.recovery_window_days,
        }
    };
    let date = secrets.use_cases.delete_secret(&q.id, deletion).await?;
    Ok(Json(json!({ "deletionDate": date.map(iso_from_millis) })))
}

pub async fn get_value(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<ValueQuery>,
) -> ApiResult<Response> {
    let value = secrets.use_cases.get_value(&q.id, &q.stage).await?;
    Ok((NO_STORE, Json(SecretValueDto::from(value))).into_response())
}

pub async fn put_value(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
    ValidatedJson(body): ValidatedJson<PutValueRequest>,
) -> ApiResult<Json<Value>> {
    let (id, stages) = secrets.use_cases.put_value(&q.id, body.value).await?;
    Ok(Json(json!({ "versionId": id, "stages": stages })))
}

pub async fn list_versions(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
) -> ApiResult<Json<Value>> {
    let versions: Vec<SecretVersionDto> = secrets
        .use_cases
        .list_versions(&q.id)
        .await?
        .into_iter()
        .map(Into::into)
        .collect();
    Ok(Json(json!({ "versions": versions })))
}

pub async fn restore_secret(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<IdQuery>,
) -> ApiResult<StatusCode> {
    secrets.use_cases.restore_secret(&q.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn random_password(
    State(secrets): State<SecretsState>,
    ValidatedQuery(q): ValidatedQuery<RandomPasswordQuery>,
) -> ApiResult<Response> {
    let password = secrets
        .use_cases
        .random_password(q.length, q.exclude_punctuation.is_true())
        .await?;
    Ok((NO_STORE, Json(json!({ "password": password }))).into_response())
}
