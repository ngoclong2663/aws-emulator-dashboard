//! DTOs. JSON is camelCase, matching `web/src/features/secrets/types.ts`.

use serde::{Deserialize, Serialize};
use shared::{aws::iso_from_millis, extract::Flag};
use validator::Validate;

use crate::domain::{Secret, SecretValue, SecretVersion, Tag};

fn current_stage() -> String {
    "AWSCURRENT".into()
}
const fn d30() -> i64 {
    30
}
const fn d32() -> i64 {
    32
}

#[derive(Deserialize)]
pub struct TagRequest {
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub value: String,
}

impl From<TagRequest> for Tag {
    fn from(t: TagRequest) -> Self {
        Self {
            key: t.key.trim().to_owned(),
            value: t.value,
        }
    }
}

#[derive(Deserialize, Validate)]
pub struct CreateSecretRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    #[validate(length(max = 2048, message = "At most 2,048 characters"))]
    pub description: String,
    #[serde(default)]
    #[validate(length(min = 1, max = 65536, message = "Enter 1 to 65,536 characters"))]
    pub value: String,
    #[serde(default)]
    pub tags: Vec<TagRequest>,
}

#[derive(Deserialize, Validate)]
pub struct UpdateSecretRequest {
    #[validate(length(max = 2048, message = "At most 2,048 characters"))]
    pub description: Option<String>,
    pub tags: Option<Vec<TagRequest>>,
}

#[derive(Deserialize, Validate)]
pub struct PutValueRequest {
    #[serde(default)]
    #[validate(length(min = 1, max = 65536, message = "Enter 1 to 65,536 characters"))]
    pub value: String,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSecretRequest {
    #[serde(default = "d30")]
    #[validate(range(min = 7, max = 30, message = "Recovery window: 7–30 days"))]
    pub recovery_window_days: i64,
    #[serde(default)]
    pub force: bool,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ListSecretsQuery {
    #[serde(default)]
    pub include_deleted: Flag,
}

#[derive(Deserialize, Validate)]
pub struct IdQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 2048, message = "id is required"))]
    pub id: String,
}

#[derive(Deserialize, Validate)]
pub struct ValueQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 2048, message = "id is required"))]
    pub id: String,
    #[serde(default = "current_stage")]
    #[validate(length(min = 1, max = 256))]
    pub stage: String,
}

#[derive(Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct RandomPasswordQuery {
    #[serde(default = "d32")]
    #[validate(range(min = 4, max = 4096, message = "Length: 4–4096"))]
    pub length: i64,
    #[serde(default)]
    pub exclude_punctuation: Flag,
}

#[derive(Serialize)]
pub struct TagDto {
    key: String,
    value: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretSummaryDto {
    name: String,
    arn: String,
    description: Option<String>,
    created_at: Option<String>,
    last_changed_at: Option<String>,
    last_accessed_at: Option<String>,
    deleted_at: Option<String>,
    tags: Vec<TagDto>,
}

impl From<Secret> for SecretSummaryDto {
    fn from(s: Secret) -> Self {
        Self {
            name: s.name,
            arn: s.arn,
            description: s.description,
            created_at: s.created_millis.map(iso_from_millis),
            last_changed_at: s.last_changed_millis.map(iso_from_millis),
            last_accessed_at: s.last_accessed_millis.map(iso_from_millis),
            deleted_at: s.deleted_millis.map(iso_from_millis),
            tags: s
                .tags
                .into_iter()
                .map(|t| TagDto {
                    key: t.key,
                    value: t.value,
                })
                .collect(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretDetailsDto {
    #[serde(flatten)]
    summary: SecretSummaryDto,
    rotation_enabled: bool,
}

impl From<Secret> for SecretDetailsDto {
    fn from(s: Secret) -> Self {
        Self {
            rotation_enabled: s.rotation_enabled,
            summary: s.into(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretValueDto {
    version_id: String,
    stages: Vec<String>,
    created_at: Option<String>,
    value: Option<String>,
    binary: Option<String>,
}

impl From<SecretValue> for SecretValueDto {
    fn from(v: SecretValue) -> Self {
        Self {
            version_id: v.version_id,
            stages: v.stages,
            created_at: v.created_millis.map(iso_from_millis),
            value: v.value,
            binary: v.binary,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretVersionDto {
    id: String,
    stages: Vec<String>,
    created_at: Option<String>,
}

impl From<SecretVersion> for SecretVersionDto {
    fn from(v: SecretVersion) -> Self {
        Self {
            id: v.id,
            stages: v.stages,
            created_at: v.created_millis.map(iso_from_millis),
        }
    }
}
