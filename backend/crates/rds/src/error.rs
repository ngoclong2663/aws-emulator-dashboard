use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum RdsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the database does not exist")]
    NotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: &'static str,
    },
}

impl From<RdsError> for AppError {
    fn from(err: RdsError) -> Self {
        match err {
            RdsError::Aws(f) => f.into(),
            RdsError::Emulator(e) => e.into(),
            RdsError::NotFound => {
                AppError::not_found("DATABASE_NOT_FOUND", "The database does not exist")
            }
            RdsError::InvalidField { field, message } => AppError::field(field, message),
        }
    }
}
