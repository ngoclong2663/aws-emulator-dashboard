use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum S3Error {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("{0}")]
    Invalid(String),
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
    #[error("{file} is over the {max_mib} MiB limit")]
    FileTooLarge { file: String, max_mib: u64 },
    #[error("these files would take the bucket past the emulator's object limit")]
    ObjectLimit {
        object_count: u64,
        incoming: u64,
        max: u64,
    },
    #[error("reading the upload failed: {0}")]
    Upload(String),
}

impl From<S3Error> for AppError {
    fn from(err: S3Error) -> Self {
        match err {
            S3Error::Aws(f) => f.into(),
            S3Error::Emulator(e) => e.into(),
            S3Error::Invalid(message) => AppError::validation(message),
            S3Error::InvalidField { field, message } => AppError::field(field, message),
            S3Error::FileTooLarge { file, max_mib } => AppError::new(
                axum::http::StatusCode::PAYLOAD_TOO_LARGE,
                "FILE_TOO_LARGE",
                format!("{file} is over the {max_mib} MiB limit"),
            )
            .with_details(json!({ "file": file, "maxUploadBytes": max_mib * 1024 * 1024 })),
            S3Error::ObjectLimit { object_count, incoming, max } => AppError::conflict(
                "BUCKET_OBJECT_LIMIT",
                "These files would take the bucket past the emulator's 1,000-object limit",
            )
            .with_details(json!({ "objectCount": object_count, "incoming": incoming, "maxObjectsPerBucket": max })),
            S3Error::Upload(message) => AppError::bad_request("INVALID_FORM", message),
        }
    }
}
