use serde_json::{Value, json};
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum VpcError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the VPC does not exist")]
    NotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
    #[error("{message}")]
    Conflict {
        code: &'static str,
        message: String,
        details: Option<Value>,
    },
}

impl VpcError {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }

    pub fn conflict(code: &'static str, message: impl Into<String>) -> Self {
        Self::Conflict {
            code,
            message: message.into(),
            details: None,
        }
    }
}

impl From<VpcError> for AppError {
    fn from(err: VpcError) -> Self {
        match err {
            VpcError::Aws(f) => f.into(),
            VpcError::Emulator(e) => e.into(),
            VpcError::NotFound => AppError::not_found("VPC_NOT_FOUND", "The VPC does not exist"),
            VpcError::InvalidField { field, message } => {
                AppError::bad_request("VALIDATION_FAILED", message.clone())
                    .with_details(json!({ "fields": { field: [message] } }))
            }
            VpcError::Conflict {
                code,
                message,
                details,
            } => {
                let error = AppError::conflict(code, message);
                match details {
                    Some(details) => error.with_details(details),
                    None => error,
                }
            }
        }
    }
}
