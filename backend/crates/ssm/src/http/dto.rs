//! DTOs. JSON is camelCase, matching `web/src/features/ssm/types.ts`.

use serde::{Deserialize, Serialize};
use shared::{aws::iso_from_millis, extract::Flag};
use validator::Validate;

use crate::domain::{
    Export, ExportFormat, Parameter, ParameterValue, ParameterVersion, SECURE_STRING, Tag,
};

fn root() -> String {
    "/".into()
}

#[derive(Deserialize, Default, Clone, Copy)]
pub enum TypeRequest {
    #[default]
    String,
    StringList,
    SecureString,
}

impl TypeRequest {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::String => "String",
            Self::StringList => "StringList",
            Self::SecureString => SECURE_STRING,
        }
    }
}

#[derive(Deserialize, Default, Clone, Copy)]
pub enum TierRequest {
    #[default]
    Standard,
    Advanced,
}

impl TierRequest {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Standard => "Standard",
            Self::Advanced => "Advanced",
        }
    }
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
pub struct CreateParameterRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default, rename = "type")]
    pub kind: TypeRequest,
    #[serde(default)]
    pub tier: TierRequest,
    #[serde(default)]
    #[validate(length(min = 1, message = "Enter a value"))]
    pub value: String,
    #[serde(default)]
    #[validate(length(max = 1024, message = "At most 1,024 characters"))]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<TagRequest>,
}

#[derive(Deserialize, Validate)]
pub struct UpdateParameterRequest {
    #[serde(default)]
    #[validate(length(min = 1, message = "Enter a value"))]
    pub value: String,
    #[validate(length(max = 1024, message = "At most 1,024 characters"))]
    pub description: Option<String>,
    /// Standard can become Advanced, never the reverse (an AWS rule).
    pub tier: Option<TierRequest>,
}

#[derive(Deserialize, Validate)]
pub struct DeleteParametersRequest {
    #[serde(default)]
    #[validate(length(
        min = 1,
        max = 1000,
        message = "Select at least one parameter (at most 1,000)"
    ))]
    pub names: Vec<String>,
}

#[derive(Deserialize, Validate)]
pub struct LabelVersionRequest {
    #[serde(default)]
    #[validate(range(min = 1, message = "Enter a version"))]
    pub version: i64,
    #[serde(default)]
    #[validate(length(min = 1, max = 10, message = "Enter 1 to 10 labels"))]
    pub labels: Vec<String>,
}

#[derive(Deserialize, Validate)]
pub struct ListParametersQuery {
    #[serde(default = "root")]
    #[validate(length(max = 1011))]
    pub path: String,
    #[serde(default = "Flag::yes")]
    pub recursive: Flag,
}

#[derive(Deserialize, Validate)]
pub struct NameQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 2048, message = "name is required"))]
    pub name: String,
}

#[derive(Deserialize, Validate)]
pub struct ValueQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 2048, message = "name is required"))]
    pub name: String,
    #[serde(default)]
    #[validate(length(max = 100))]
    pub selector: String,
    #[serde(default)]
    pub decrypt: Flag,
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum FormatRequest {
    #[default]
    Env,
    Json,
}

impl From<FormatRequest> for ExportFormat {
    fn from(f: FormatRequest) -> Self {
        match f {
            FormatRequest::Env => Self::Env,
            FormatRequest::Json => Self::Json,
        }
    }
}

#[derive(Deserialize, Validate)]
pub struct ExportQuery {
    #[serde(default = "root")]
    #[validate(length(max = 1011))]
    pub path: String,
    #[serde(default)]
    pub format: FormatRequest,
}

#[derive(Serialize)]
pub struct TagDto {
    key: String,
    value: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParameterSummaryDto {
    name: String,
    arn: String,
    #[serde(rename = "type")]
    kind: String,
    tier: String,
    version: i64,
    description: Option<String>,
    last_modified_at: Option<String>,
}

impl From<Parameter> for ParameterSummaryDto {
    fn from(p: Parameter) -> Self {
        Self {
            name: p.name,
            arn: p.arn,
            kind: p.kind,
            tier: p.tier,
            version: p.version,
            description: p.description,
            last_modified_at: p.last_modified_millis.map(iso_from_millis),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParameterDetailsDto {
    #[serde(flatten)]
    summary: ParameterSummaryDto,
    last_modified_by: Option<String>,
    tags: Vec<TagDto>,
}

impl ParameterDetailsDto {
    pub fn new(parameter: Parameter, tags: Vec<Tag>) -> Self {
        Self {
            last_modified_by: parameter.last_modified_by.clone(),
            summary: parameter.into(),
            tags: tags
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
pub struct ParameterValueDto {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    version: i64,
    value: String,
    encrypted: bool,
}

impl ParameterValueDto {
    pub fn new(value: ParameterValue, decrypted: bool) -> Self {
        Self {
            encrypted: value.kind == SECURE_STRING && !decrypted,
            name: value.name,
            kind: value.kind,
            version: value.version,
            value: value.value,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParameterVersionDto {
    version: i64,
    value: Option<String>,
    labels: Vec<String>,
    tier: String,
    last_modified_at: Option<String>,
    last_modified_by: Option<String>,
}

impl From<ParameterVersion> for ParameterVersionDto {
    fn from(v: ParameterVersion) -> Self {
        Self {
            version: v.version,
            // Without decryption a SecureString is only ciphertext, so it is left out.
            value: (v.kind != SECURE_STRING).then_some(v.value),
            labels: v.labels,
            tier: v.tier,
            last_modified_at: v.last_modified_millis.map(iso_from_millis),
            last_modified_by: v.last_modified_by,
        }
    }
}

#[derive(Serialize)]
pub struct ExportDto {
    content: String,
    count: usize,
    duplicates: Vec<String>,
}

impl From<Export> for ExportDto {
    fn from(e: Export) -> Self {
        Self {
            content: e.content,
            count: e.count,
            duplicates: e.duplicates,
        }
    }
}
