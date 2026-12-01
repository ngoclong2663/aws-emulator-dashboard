use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum ElastiCacheError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the cache does not exist")]
    NotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: &'static str,
    },
}

impl From<ElastiCacheError> for AppError {
    fn from(err: ElastiCacheError) -> Self {
        match err {
            ElastiCacheError::Aws(f) => f.into(),
            ElastiCacheError::Emulator(e) => e.into(),
            ElastiCacheError::NotFound => {
                AppError::not_found("CACHE_NOT_FOUND", "The cache does not exist")
            }
            ElastiCacheError::InvalidField { field, message } => AppError::field(field, message),
        }
    }
}
