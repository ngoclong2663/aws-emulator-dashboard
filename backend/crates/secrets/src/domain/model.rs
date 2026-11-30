#[derive(Debug, Clone)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

/// Metadata only: values are read one by one, on demand.
#[derive(Debug, Clone)]
pub struct Secret {
    pub name: String,
    pub arn: String,
    pub description: Option<String>,
    pub created_millis: Option<i64>,
    pub last_changed_millis: Option<i64>,
    pub last_accessed_millis: Option<i64>,
    /// When deletion was requested.
    pub deleted_millis: Option<i64>,
    pub tags: Vec<Tag>,
    pub rotation_enabled: bool,
}

/// No `Debug` on the types that carry values: they must never reach the logs.
pub struct NewSecret {
    pub name: String,
    pub description: Option<String>,
    pub value: String,
    pub tags: Vec<Tag>,
}

/// What the caller may change; `None` keeps the current setting. `tags` replaces the whole set.
pub struct SecretUpdate {
    pub description: Option<String>,
    pub tags: Option<Vec<Tag>>,
}

pub struct SecretValue {
    pub version_id: String,
    pub stages: Vec<String>,
    pub created_millis: Option<i64>,
    pub value: Option<String>,
    /// Base64.
    pub binary: Option<String>,
}

pub struct SecretVersion {
    pub id: String,
    pub stages: Vec<String>,
    pub created_millis: Option<i64>,
}

#[derive(Debug, Clone, Copy)]
pub enum Deletion {
    RecoveryWindow { days: i64 },
    Force,
}
