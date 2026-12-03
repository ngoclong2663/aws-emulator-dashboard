use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum TagsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
}

impl From<TagsError> for AppError {
    fn from(err: TagsError) -> Self {
        match err {
            TagsError::Aws(f) => f.into(),
            TagsError::Emulator(e) => e.into(),
        }
    }
}
