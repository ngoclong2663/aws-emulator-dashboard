use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum KinesisError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The stream does not exist")]
    StreamNotFound,
    #[error("The shard does not exist in this stream")]
    ShardNotFound,
    #[error("The stream's key is disabled: {0}")]
    KeyDisabled(String),
    #[error("The stream's key can't be used: {0}")]
    KeyUnusable(String),
    #[error("The stream's key can't be used: {0}")]
    KeyPendingDeletion(String),
    /// Kinesis refused the request, in its words, under the code of what was asked.
    #[error("{1}")]
    Invalid(&'static str, String),
    #[error("{0}")]
    Busy(String),
    #[error(
        "An on-demand stream manages its shards: only a provisioned stream's shard count can be set"
    )]
    OnDemand,
}

impl KinesisError {
    /// Kinesis calls a missing stream and a missing shard ResourceNotFoundException, which the
    /// shared mapping takes for a table. `invalid`: the code of a refused argument.
    pub fn about(self, invalid: &'static str) -> Self {
        let Self::Aws(f) = self else {
            return self;
        };
        let message = js_trim(f.message.split('\n').next().unwrap_or_default()).to_owned();
        let code = f.code.as_deref().unwrap_or_default();
        match code {
            "ResourceNotFoundException" if message.starts_with("Could not find shard") => {
                Self::ShardNotFound
            }
            "ResourceNotFoundException" => Self::StreamNotFound,
            "KMSDisabledException" => Self::KeyDisabled(message),
            "KMSInvalidStateException" => Self::KeyPendingDeletion(message),
            c if c.starts_with("KMS") => Self::KeyUnusable(message),
            "ExpiredIteratorException" => Self::Invalid(
                "INVALID_POSITION",
                "Kinesis keeps a read position for 5 minutes, and this one expired: read again"
                    .into(),
            ),
            "InvalidArgumentException" | "ValidationException" => Self::Invalid(
                invalid,
                if message.is_empty() {
                    "Kinesis refused the request".into()
                } else {
                    message
                },
            ),
            "ResourceInUseException" | "LimitExceededException" => {
                Self::Busy(if message.is_empty() {
                    "The stream is busy".into()
                } else {
                    message
                })
            }
            _ => Self::Aws(f),
        }
    }
}

impl From<KinesisError> for AppError {
    fn from(err: KinesisError) -> Self {
        let message = err.to_string();
        match err {
            KinesisError::Aws(f) => f.into(),
            KinesisError::Emulator(e) => e.into(),
            KinesisError::StreamNotFound => AppError::not_found("STREAM_NOT_FOUND", message),
            KinesisError::ShardNotFound => AppError::not_found("SHARD_NOT_FOUND", message),
            KinesisError::KeyDisabled(_) | KinesisError::KeyUnusable(_) => {
                AppError::bad_request("KEY_DISABLED", message)
            }
            KinesisError::KeyPendingDeletion(_) => {
                AppError::bad_request("KEY_PENDING_DELETION", message)
            }
            KinesisError::Invalid(code, reason) => AppError::bad_request(code, reason),
            KinesisError::Busy(reason) => AppError::conflict("STREAM_BUSY", reason),
            KinesisError::OnDemand => AppError::bad_request("AWS_VALIDATION_ERROR", message)
                .with_details(
                    json!({ "fields": { "shards": ["On-demand streams manage their shards"] } }),
                ),
        }
    }
}
