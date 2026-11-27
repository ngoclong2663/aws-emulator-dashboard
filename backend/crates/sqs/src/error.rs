use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum SqsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("{0}")]
    Invalid(String),
    /// A field error. `message` is the summary, `hint` the text shown next to the field.
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
        hint: String,
    },
}

impl SqsError {
    pub fn field(field: &'static str, message: impl Into<String>, hint: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
            hint: hint.into(),
        }
    }
}

impl From<SqsError> for AppError {
    fn from(err: SqsError) -> Self {
        match err {
            SqsError::Aws(f) => f.into(),
            SqsError::Emulator(e) => e.into(),
            SqsError::Invalid(message) => AppError::validation(message),
            SqsError::InvalidField {
                field,
                message,
                hint,
            } => AppError::bad_request("VALIDATION_FAILED", message)
                .with_details(json!({ "fields": { field: [hint] } })),
        }
    }
}
