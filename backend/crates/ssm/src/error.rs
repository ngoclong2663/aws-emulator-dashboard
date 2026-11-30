use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum SsmError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the parameter does not exist")]
    NotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
}

impl SsmError {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }
}

impl From<SsmError> for AppError {
    fn from(err: SsmError) -> Self {
        match err {
            SsmError::Aws(f) => f.into(),
            SsmError::Emulator(e) => e.into(),
            SsmError::NotFound => {
                AppError::not_found("PARAMETER_NOT_FOUND", "The parameter does not exist")
            }
            SsmError::InvalidField { field, message } => {
                AppError::bad_request("VALIDATION_FAILED", message.clone())
                    .with_details(json!({ "fields": { field: [message] } }))
            }
        }
    }
}
