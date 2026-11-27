use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum IamError {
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
    /// The emulator user, AWS managed policies and service-linked roles.
    #[error("{0}")]
    Protected(&'static str),
    #[error("{0}")]
    NotFound(String),
}

impl From<IamError> for AppError {
    fn from(err: IamError) -> Self {
        match err {
            IamError::Aws(f) => f.into(),
            IamError::Emulator(e) => e.into(),
            IamError::Invalid(message) => AppError::validation(message),
            IamError::InvalidField { field, message } => AppError::field(field, message),
            IamError::Protected(message) => AppError::conflict("IAM_PROTECTED", message),
            IamError::NotFound(message) => AppError::not_found("IAM_NOT_FOUND", message),
        }
    }
}
