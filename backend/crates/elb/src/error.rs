use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum ElbError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the load balancer does not exist")]
    LoadBalancerNotFound,
    #[error("the target group does not exist")]
    TargetGroupNotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: &'static str,
    },
}

impl From<ElbError> for AppError {
    fn from(err: ElbError) -> Self {
        match err {
            ElbError::Aws(f) => f.into(),
            ElbError::Emulator(e) => e.into(),
            ElbError::LoadBalancerNotFound => AppError::not_found(
                "LOAD_BALANCER_NOT_FOUND",
                "The load balancer does not exist",
            ),
            ElbError::TargetGroupNotFound => {
                AppError::not_found("TARGET_GROUP_NOT_FOUND", "The target group does not exist")
            }
            ElbError::InvalidField { field, message } => AppError::field(field, message),
        }
    }
}
