//! Read models serialize as they are (camelCase), matching `web/src/features/kms/types.ts`.

use std::collections::HashMap;

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Key {
    pub id: String,
    pub arn: String,
    pub aliases: Vec<String>,
    pub description: String,
    /// Enabled, Disabled, PendingDeletion, PendingImport…
    pub state: String,
    /// "CUSTOMER" or "AWS".
    pub manager: String,
    /// SYMMETRIC_DEFAULT, RSA_2048, ECC_NIST_P256, HMAC_256…
    pub spec: String,
    pub usage: String,
    pub origin: String,
    pub multi_region: bool,
    pub created_at: Option<String>,
    pub deletion_date: Option<String>,
    /// None where rotation doesn't apply or can't be read: asymmetric and HMAC keys, a key
    /// pending deletion.
    pub rotation: Option<bool>,
}

/// DescribeKey's answer.
#[derive(Debug, Clone, Default)]
pub struct KeyMetadata {
    pub key_id: String,
    pub arn: String,
    pub description: String,
    pub state: String,
    pub manager: String,
    pub spec: String,
    pub usage: String,
    pub origin: String,
    pub multi_region: bool,
    pub created_at: Option<String>,
    pub deletion_date: Option<String>,
    pub encryption_algorithms: Vec<String>,
    pub signing_algorithms: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct Alias {
    pub name: String,
    pub arn: String,
    pub target_key_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RotationStatus {
    pub enabled: bool,
    pub period_days: Option<i64>,
    pub next: Option<String>,
}

/// `type`: AUTOMATIC or ON_DEMAND. `state`: CURRENT or NON_CURRENT.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rotation {
    pub material_id: String,
    pub date: Option<String>,
    #[serde(rename = "type")]
    pub kind: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Grant {
    pub id: String,
    pub name: String,
    pub grantee: String,
    pub operations: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyDetails {
    #[serde(flatten)]
    pub key: Key,
    pub policy: Option<String>,
    pub rotation_period_days: Option<i64>,
    pub next_rotation: Option<String>,
    pub rotations: Vec<Rotation>,
    pub grants: Vec<Grant>,
    pub tags: Vec<Tag>,
    pub encryption_algorithms: Vec<String>,
    pub signing_algorithms: Vec<String>,
}

/// A resource that reports this key. `href`: its page in the console, when there is one.
#[derive(Debug, Clone, Serialize)]
pub struct KeyUser {
    pub service: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub href: Option<String>,
}

/// `unreadable`: services whose resources couldn't be read; the list may miss some there.
#[derive(Debug, Clone, Serialize)]
pub struct KeyUsers {
    pub users: Vec<KeyUser>,
    pub unreadable: Vec<String>,
}

/// An encrypted resource, with the key its service reports (or the service's AWS managed key when
/// it names none and the service has one).
#[derive(Debug, Clone)]
pub struct Reported {
    pub user: KeyUser,
    pub key: Option<String>,
}

/// The services whose resources may use a key, in the console's words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Service {
    S3,
    Sqs,
    DynamoDb,
    SecretsManager,
    ParameterStore,
    Rds,
    Efs,
    Kinesis,
    Sns,
}

impl Service {
    pub const ALL: [Service; 9] = [
        Self::S3,
        Self::Sqs,
        Self::DynamoDb,
        Self::SecretsManager,
        Self::ParameterStore,
        Self::Rds,
        Self::Efs,
        Self::Kinesis,
        Self::Sns,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::S3 => "S3",
            Self::Sqs => "SQS",
            Self::DynamoDb => "DynamoDB",
            Self::SecretsManager => "Secrets Manager",
            Self::ParameterStore => "Parameter Store",
            Self::Rds => "RDS",
            Self::Efs => "EFS",
            Self::Kinesis => "Kinesis",
            Self::Sns => "SNS",
        }
    }
}

/// Pairs of text that must be given again, exactly, to decrypt. Empty: none.
pub type Context = HashMap<String, String>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Encrypted {
    pub ciphertext: String,
    pub key_arn: String,
}

/// `text`: the plain text as UTF-8, or None when it isn't.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Decrypted {
    pub text: Option<String>,
    pub base64: String,
    pub key_arn: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataKey {
    pub plaintext: String,
    pub ciphertext: String,
    pub key_arn: String,
    pub bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct KeyId {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Deletion {
    pub id: String,
    pub deletion_date: Option<String>,
}
