//! Request and response DTOs. JSON is camelCase, matching `web/src/features/s3/types.ts`.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use validator::Validate;

use crate::{
    application::{BucketSummary, DeleteResult, ObjectDetails},
    domain::{Listing, MAX_OBJECTS_PER_BUCKET, MAX_REQUEST_BYTES, last_segment},
};

#[derive(Debug, Deserialize, Validate)]
pub struct CreateBucketRequest {
    #[validate(length(min = 3, max = 63, message = "Use 3 to 63 characters"))]
    pub name: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ListObjectsQuery {
    #[serde(default)]
    #[validate(length(max = 1024))]
    pub prefix: String,
    #[serde(default)]
    #[validate(length(max = 1024))]
    pub search: String,
    pub token: Option<String>,
    #[validate(range(min = 1, max = 1000, message = "limit must be 1 to 1000"))]
    pub limit: Option<i32>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct DeleteBucketQuery {
    pub force: Option<String>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct DeleteObjectsRequest {
    #[serde(default)]
    #[validate(length(max = 1000, message = "At most 1,000 keys at once"))]
    pub keys: Vec<String>,
    #[serde(default)]
    #[validate(length(max = 100, message = "At most 100 folders at once"))]
    pub prefixes: Vec<String>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateFolderRequest {
    #[validate(length(min = 1, max = 1024, message = "key is required"))]
    pub key: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct KeyQuery {
    /// Checked by [`KeyQuery::key`]: a missing key is a form-level error, as in the Next.js layer.
    #[serde(default)]
    pub key: Option<String>,
    pub inline: Option<String>,
}

impl KeyQuery {
    pub fn key(&self) -> Result<String, shared::error::AppError> {
        match self.key.as_deref() {
            Some(k) if !k.is_empty() && k.len() <= 1024 => Ok(k.to_owned()),
            _ => Err(shared::error::AppError::form("key is required")),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BucketDto {
    name: String,
    created_at: Option<String>,
    object_count: u64,
    total_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitsDto {
    max_objects_per_bucket: u64,
    max_upload_bytes: u64,
    max_request_bytes: u64,
}

#[derive(Serialize)]
pub struct ListBucketsResponse {
    buckets: Vec<BucketDto>,
    limits: LimitsDto,
}

impl ListBucketsResponse {
    pub fn new(summaries: Vec<BucketSummary>, max_upload_bytes: u64) -> Self {
        Self {
            buckets: summaries
                .into_iter()
                .map(|s| BucketDto {
                    name: s.bucket.name,
                    created_at: s.bucket.created_at,
                    object_count: s.usage.object_count,
                    total_bytes: s.usage.total_bytes,
                })
                .collect(),
            limits: LimitsDto {
                max_objects_per_bucket: MAX_OBJECTS_PER_BUCKET,
                max_upload_bytes,
                max_request_bytes: MAX_REQUEST_BYTES,
            },
        }
    }
}

#[derive(Serialize)]
pub struct FolderDto {
    prefix: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectDto {
    key: String,
    name: String,
    size: u64,
    last_modified: Option<String>,
    etag: Option<String>,
    storage_class: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListObjectsResponse {
    bucket: String,
    prefix: String,
    folders: Vec<FolderDto>,
    objects: Vec<ObjectDto>,
    next_token: Option<String>,
}

impl ListObjectsResponse {
    pub fn new(bucket: String, prefix: String, listing: Listing) -> Self {
        Self {
            bucket,
            prefix,
            folders: listing
                .folders
                .into_iter()
                .map(|p| FolderDto {
                    name: last_segment(&p).to_owned(),
                    prefix: p,
                })
                .collect(),
            objects: listing
                .objects
                .into_iter()
                .map(|o| ObjectDto {
                    name: last_segment(&o.key).to_owned(),
                    key: o.key,
                    size: o.size,
                    last_modified: o.last_modified,
                    etag: o.etag,
                    storage_class: o.storage_class,
                })
                .collect(),
            next_token: listing.next_token,
        }
    }
}

#[derive(Serialize)]
pub struct UploadedDto {
    pub key: String,
    pub size: u64,
}

#[derive(Serialize)]
pub struct UploadResponse {
    pub uploaded: Vec<UploadedDto>,
}

#[derive(Serialize)]
pub struct DeleteFailureDto {
    key: String,
    message: String,
}

#[derive(Serialize)]
pub struct DeleteObjectsResponse {
    deleted: u64,
    errors: Vec<DeleteFailureDto>,
}

impl From<DeleteResult> for DeleteObjectsResponse {
    fn from(r: DeleteResult) -> Self {
        Self {
            deleted: r.deleted,
            errors: r
                .errors
                .into_iter()
                .map(|e| DeleteFailureDto {
                    key: e.key,
                    message: e.message,
                })
                .collect(),
        }
    }
}

#[derive(Serialize)]
pub struct TagDto {
    key: String,
    value: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectDetailsResponse {
    bucket: String,
    key: String,
    size: u64,
    content_type: Option<String>,
    etag: Option<String>,
    last_modified: Option<String>,
    storage_class: Option<String>,
    version_id: Option<String>,
    server_side_encryption: Option<String>,
    metadata: serde_json::Map<String, Value>,
    tags: Vec<TagDto>,
}

impl ObjectDetailsResponse {
    pub fn new(bucket: String, key: String, d: ObjectDetails) -> Self {
        Self {
            bucket,
            key,
            size: d.head.size,
            content_type: d.head.content_type,
            etag: d.head.etag,
            last_modified: d.head.last_modified,
            storage_class: d.head.storage_class,
            version_id: d.head.version_id,
            server_side_encryption: d.head.server_side_encryption,
            metadata: d
                .head
                .metadata
                .into_iter()
                .map(|(k, v)| (k, Value::String(v)))
                .collect(),
            tags: d
                .tags
                .into_iter()
                .map(|(key, value)| TagDto { key, value })
                .collect(),
        }
    }
}
