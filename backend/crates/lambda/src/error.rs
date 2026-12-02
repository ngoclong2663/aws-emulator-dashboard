use axum::http::StatusCode;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum LambdaError {
    #[error(transparent)]
    Aws(AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The function does not exist")]
    FunctionNotFound,
    #[error("A function with this name already exists")]
    FunctionExists,
    /// It is being created or changed.
    #[error("{0}")]
    NotReady(String),
    #[error("{0}")]
    InvalidZip(String),
    #[error("{0}")]
    HandlerNotInZip(String),
    #[error("{0}")]
    RoleNotUsable(String),
    #[error("{0}")]
    RuntimeNotSupported(String),
    #[error("{0}")]
    ZipTooLarge(String),
    #[error("{0}")]
    ZipNotFound(String),
}

/// Every call here names one function, so a missing resource is that function.
impl From<AwsFailure> for LambdaError {
    fn from(f: AwsFailure) -> Self {
        match f.code.as_deref() {
            Some("ResourceNotFoundException") => Self::FunctionNotFound,
            Some("ResourceConflictException") if f.message.contains("already exist") => {
                Self::FunctionExists
            }
            Some("ResourceConflictException") => Self::NotReady(
                "The function is being created or changed. Try again in a few seconds".into(),
            ),
            Some("InvalidRuntimeException") => Self::RuntimeNotSupported(
                "The emulator runs only Node.js and Python functions".into(),
            ),
            _ => Self::Aws(f),
        }
    }
}

impl From<LambdaError> for AppError {
    fn from(err: LambdaError) -> Self {
        let message = err.to_string();
        match err {
            LambdaError::Aws(f) => f.into(),
            LambdaError::Emulator(e) => e.into(),
            LambdaError::FunctionNotFound => AppError::not_found("FUNCTION_NOT_FOUND", message),
            LambdaError::FunctionExists => AppError::conflict("FUNCTION_ALREADY_EXISTS", message),
            LambdaError::NotReady(_) => AppError::conflict("FUNCTION_NOT_READY", message),
            LambdaError::InvalidZip(_) => AppError::bad_request("INVALID_ZIP", message),
            LambdaError::HandlerNotInZip(_) => AppError::bad_request("HANDLER_NOT_IN_ZIP", message),
            LambdaError::RoleNotUsable(_) => AppError::bad_request("ROLE_NOT_USABLE", message),
            LambdaError::RuntimeNotSupported(_) => {
                AppError::bad_request("RUNTIME_NOT_SUPPORTED", message)
            }
            LambdaError::ZipTooLarge(_) => {
                AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "ZIP_TOO_LARGE", message)
            }
            LambdaError::ZipNotFound(_) => AppError::not_found("ZIP_NOT_FOUND", message),
        }
    }
}
