use axum::{
    Json,
    body::Body,
    extract::{Multipart, Path, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use futures_util::{StreamExt, TryStreamExt};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::json;
use shared::{
    error::AppError,
    extract::{ValidatedJson, ValidatedQuery},
};
use tokio_util::io::ReaderStream;

use super::{S3State, dto::*};
use crate::domain::{Preview, last_segment};

type ApiResult<T> = Result<T, AppError>;

pub async fn list_buckets(State(s3): State<S3State>) -> ApiResult<Json<ListBucketsResponse>> {
    let summaries = s3.use_cases.list_buckets().await?;
    Ok(Json(ListBucketsResponse::new(
        summaries,
        s3.use_cases.max_upload_bytes(),
    )))
}

pub async fn create_bucket(
    State(s3): State<S3State>,
    ValidatedJson(body): ValidatedJson<CreateBucketRequest>,
) -> ApiResult<Response> {
    let name = body.name.trim().to_owned();
    s3.use_cases.create_bucket(&name).await?;
    Ok((StatusCode::CREATED, Json(json!({ "name": name }))).into_response())
}

pub async fn delete_bucket(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<DeleteBucketQuery>,
) -> ApiResult<StatusCode> {
    s3.use_cases
        .delete_bucket(&bucket, q.force.as_deref() == Some("true"))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn empty_bucket(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let deleted = s3.use_cases.empty_bucket(&bucket).await?;
    Ok(Json(json!({ "deleted": deleted })))
}

pub async fn list_objects(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<ListObjectsQuery>,
) -> ApiResult<Json<ListObjectsResponse>> {
    let listing = s3
        .use_cases
        .list_objects(
            &bucket,
            &q.prefix,
            &q.search,
            q.limit.unwrap_or(200),
            q.token,
        )
        .await?;
    Ok(Json(ListObjectsResponse::new(bucket, q.prefix, listing)))
}

/// `multipart/form-data`: a `prefix` field, then one or more `file` fields, streamed one by one.
pub async fn upload_objects(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    mut form: Multipart,
) -> ApiResult<Response> {
    let invalid = |e: axum::extract::multipart::MultipartError| {
        AppError::bad_request("INVALID_FORM", e.body_text())
    };
    let mut prefix = String::new();
    let mut uploaded = Vec::new();
    let mut counter = None;

    while let Some(field) = form.next_field().await.map_err(invalid)? {
        match field.name() {
            Some("prefix") => prefix = field.text().await.map_err(invalid)?,
            Some("file") => {
                if uploaded.len() >= 100 {
                    return Err(AppError::validation("Upload at most 100 files at once"));
                }
                let counter = match counter.as_mut() {
                    Some(c) => c,
                    None => counter.insert(s3.use_cases.start_upload(&bucket).await?),
                };
                let file_name = field.file_name().unwrap_or("upload").to_owned();
                let content_type = field
                    .content_type()
                    .unwrap_or("application/octet-stream")
                    .to_owned();
                let stream = field
                    .map_err(|e| std::io::Error::other(e.body_text()))
                    .boxed();
                let (key, size) = s3
                    .use_cases
                    .upload_object(counter, &bucket, &prefix, &file_name, &content_type, stream)
                    .await?;
                uploaded.push(UploadedDto { key, size });
            }
            _ => {}
        }
    }
    if uploaded.is_empty() {
        return Err(AppError::validation("Choose at least one file"));
    }
    Ok((StatusCode::CREATED, Json(UploadResponse { uploaded })).into_response())
}

pub async fn delete_objects(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedJson(body): ValidatedJson<DeleteObjectsRequest>,
) -> ApiResult<Json<DeleteObjectsResponse>> {
    let result = s3
        .use_cases
        .delete_objects(&bucket, &body.keys, &body.prefixes)
        .await?;
    Ok(Json(result.into()))
}

pub async fn create_folder(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedJson(body): ValidatedJson<CreateFolderRequest>,
) -> ApiResult<Response> {
    s3.use_cases.create_folder(&bucket, &body.key).await?;
    Ok((StatusCode::CREATED, Json(json!({ "key": body.key }))).into_response())
}

/// Streams the object. `?inline=1` displays it (image previews); otherwise it downloads.
pub async fn download(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<KeyQuery>,
) -> ApiResult<Response> {
    let key = q.key()?;
    let object = s3.use_cases.get_object(&bucket, &key).await?;
    let file = utf8_percent_encode(
        match last_segment(&key) {
            "" => "download",
            name => name,
        },
        NON_ALPHANUMERIC,
    )
    .to_string();
    let disposition = if q.inline.as_deref() == Some("1") {
        "inline"
    } else {
        "attachment"
    };

    let mut response = Response::new(Body::from_stream(ReaderStream::new(object.body)));
    let headers = response.headers_mut();
    let value = |v: String| HeaderValue::from_str(&v).map_err(AppError::internal);
    headers.insert(
        header::CONTENT_TYPE,
        value(
            object
                .content_type
                .unwrap_or_else(|| "application/octet-stream".into()),
        )?,
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        value(format!("{disposition}; filename*=UTF-8''{file}"))?,
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if let Some(len) = object.content_length {
        headers.insert(header::CONTENT_LENGTH, value(len.to_string())?);
    }
    if let Some(etag) = object.etag {
        headers.insert(header::ETAG, value(etag)?);
    }
    Ok(response)
}

pub async fn object_details(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<KeyQuery>,
) -> ApiResult<Json<ObjectDetailsResponse>> {
    let key = q.key()?;
    let details = s3.use_cases.object_details(&bucket, &key).await?;
    Ok(Json(ObjectDetailsResponse::new(bucket, key, details)))
}

pub async fn object_preview(
    State(s3): State<S3State>,
    Path(bucket): Path<String>,
    ValidatedQuery(q): ValidatedQuery<KeyQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let (preview, content_type) = s3.use_cases.object_preview(&bucket, &q.key()?).await?;
    Ok(Json(match preview {
        Preview::Text { text, truncated } => {
            json!({ "kind": "text", "text": text, "truncated": truncated, "contentType": content_type })
        }
        Preview::Json { text, truncated } => {
            json!({ "kind": "json", "text": text, "truncated": truncated, "contentType": content_type })
        }
        Preview::Image => json!({ "kind": "image", "contentType": content_type }),
        Preview::None => json!({ "kind": "none", "contentType": content_type }),
    }))
}
