#[derive(Debug, Clone)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

/// Metadata only: values are read one by one, on demand.
#[derive(Debug, Clone)]
pub struct Parameter {
    pub name: String,
    pub arn: String,
    pub kind: String,
    pub tier: String,
    pub version: i64,
    pub description: Option<String>,
    pub last_modified_millis: Option<i64>,
    pub last_modified_by: Option<String>,
}

/// A value to write. No `Debug`: values must never reach the logs.
pub struct PutParameter {
    pub name: String,
    pub kind: String,
    pub tier: String,
    pub value: String,
    pub description: Option<String>,
    pub tags: Vec<Tag>,
    pub overwrite: bool,
}

/// What the caller may change; `None` keeps the current setting.
pub struct ParameterUpdate {
    pub value: String,
    pub description: Option<String>,
    pub tier: Option<String>,
}

pub struct ParameterValue {
    pub name: String,
    pub kind: String,
    pub version: i64,
    pub value: String,
}

pub struct ParameterVersion {
    pub kind: String,
    pub version: i64,
    pub value: String,
    pub labels: Vec<String>,
    pub tier: String,
    pub last_modified_millis: Option<i64>,
    pub last_modified_by: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ExportFormat {
    Env,
    Json,
}

pub struct Export {
    pub content: String,
    pub count: usize,
    /// Variable names produced by more than one parameter; the last one wins.
    pub duplicates: Vec<String>,
}

pub const SECURE_STRING: &str = "SecureString";
