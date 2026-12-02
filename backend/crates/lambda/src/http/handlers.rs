use std::collections::BTreeMap;

use axum::{
    Json,
    extract::{Multipart, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use shared::{
    error::AppError,
    extract::{NO_STORE, ValidatedJson, ValidatedQuery},
};

use super::{
    LambdaState,
    dto::{self, FunctionQuery, InvokeRequest, SourceQuery},
};
use crate::{
    application::check_code::too_large_error,
    domain::{Code, FunctionDetails, LogEvents, rules},
};

type ApiResult<T> = Result<T, AppError>;
type Lambda = State<LambdaState>;

pub async fn list_functions(State(s): Lambda) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_functions().await?;
    Ok(Json(json!({ "functions": found })))
}

pub async fn get_function(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
) -> ApiResult<Json<FunctionDetails>> {
    Ok(Json(s.use_cases.get_function(&q.name).await?))
}

pub async fn get_environment(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
) -> ApiResult<Response> {
    let variables = s.use_cases.get_environment(&q.name).await?;
    Ok((NO_STORE, Json(json!({ "variables": variables }))).into_response())
}

pub async fn get_log(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
) -> ApiResult<Json<LogEvents>> {
    Ok(Json(s.use_cases.get_log(&q.name).await?))
}

pub async fn list_source_triggers(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<SourceQuery>,
) -> ApiResult<Json<Value>> {
    let found = s.use_cases.list_source_triggers(&q.arn).await?;
    Ok(Json(json!({ "triggers": found })))
}

/// The text fields, and the zip read with a cap while it streams.
struct Form {
    fields: BTreeMap<String, String>,
    zip: Option<Vec<u8>>,
}

async fn read_form(mut form: Multipart) -> ApiResult<Form> {
    let invalid = |e: axum::extract::multipart::MultipartError| {
        AppError::bad_request("INVALID_FORM", e.body_text())
    };
    let mut fields = BTreeMap::new();
    let mut zip = None;
    // A zip that is too large is still read to its end, without keeping it: answering before
    // the client has sent everything can reset its connection before it reads the answer.
    let mut too_large = false;
    while let Some(mut field) = form.next_field().await.map_err(invalid)? {
        let Some(name) = field.name().map(str::to_owned) else {
            continue;
        };
        if name == "file" {
            let mut bytes = Vec::new();
            while let Some(chunk) = field.chunk().await.map_err(invalid)? {
                too_large |= bytes.len() + chunk.len() > rules::MAX_ZIP_BYTES;
                if !too_large {
                    bytes.extend_from_slice(&chunk);
                }
            }
            zip = Some(bytes);
        } else {
            fields.insert(name, field.text().await.map_err(invalid)?);
        }
    }
    if too_large {
        return Err(too_large_error().into());
    }
    Ok(Form { fields, zip })
}

/// A zip sent here, or one in S3: exactly one of them.
fn code_of(form: Form) -> ApiResult<Code> {
    let get = |k: &str| {
        form.fields
            .get(k)
            .map(|v| v.trim().to_owned())
            .unwrap_or_default()
    };
    let (bucket, key) = (get("s3Bucket"), get("s3Key"));
    let in_s3 = !bucket.is_empty() || !key.is_empty();
    match (form.zip, in_s3) {
        (Some(_), true) => Err(AppError::form("Choose a zip or a zip in S3, not both")),
        (Some(bytes), false) => Ok(Code::Zip(bytes)),
        (None, true) if bucket.is_empty() || key.is_empty() => {
            Err(AppError::form("Enter the bucket and the key of the zip"))
        }
        (None, true) => Ok(Code::S3 { bucket, key }),
        (None, false) => Err(AppError::form("Choose a zip, or a zip in S3")),
    }
}

/// `multipart/form-data`: the settings, then `file`, or `s3Bucket` and `s3Key`.
pub async fn create_function(State(s): Lambda, form: Multipart) -> ApiResult<Response> {
    let form = read_form(form).await?;
    let function = dto::new_function(&form.fields)?;
    let code = code_of(form)?;
    let created = s.use_cases.create_function(function, code).await?;
    Ok((StatusCode::CREATED, Json(created)).into_response())
}

pub async fn update_code(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
    form: Multipart,
) -> ApiResult<Response> {
    let code = code_of(read_form(form).await?)?;
    let updated = s.use_cases.update_code(&q.name, code).await?;
    Ok(Json(updated).into_response())
}

/// The result may hold what the function read: never stored.
pub async fn invoke_function(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
    ValidatedJson(body): ValidatedJson<InvokeRequest>,
) -> ApiResult<Response> {
    let result = s.use_cases.invoke_function(&q.name, &body.event).await?;
    Ok((NO_STORE, Json(result)).into_response())
}

pub async fn delete_function(
    State(s): Lambda,
    ValidatedQuery(q): ValidatedQuery<FunctionQuery>,
) -> ApiResult<StatusCode> {
    s.use_cases.delete_function(&q.name).await?;
    Ok(StatusCode::NO_CONTENT)
}
