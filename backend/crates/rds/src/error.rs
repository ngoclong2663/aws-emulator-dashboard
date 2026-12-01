use crate::domain::checks::Problem;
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
    #[error("the snapshot does not exist")]
    SnapshotNotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
    #[error("{0}")]
    InvalidForm(&'static str),
    #[error("{0}")]
    InvalidState(&'static str),
    #[error("the database has deletion protection")]
    Protected,
    #[error("{0}")]
    Refused(String),
}

/// The emulator names the parameter only in the message.
fn field_of(message: &str) -> Option<&'static str> {
    let message = message.to_lowercase();
    let has = |words: &str| message.contains(words);
    if has("db instance class") {
        Some("instanceClass")
    } else if has("cannot find version") {
        Some("engineVersion")
    } else if has("storage size") {
        Some("storage")
    } else if has("master user name") || has("masterusername") {
        Some("username")
    } else {
        None
    }
}

impl RdsError {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }

    /// Turns what AWS refuses into an error on a form field, where it is about one.
    pub fn explained(self) -> Self {
        let Self::Aws(failure) = &self else {
            return self;
        };
        match failure.code.as_deref() {
            Some("InvalidParameterValue" | "InvalidParameterCombination") => {
                let message = failure.message.clone();
                match field_of(&message) {
                    Some(field) => Self::field(field, message),
                    None => Self::Refused(message),
                }
            }
            _ => self,
        }
    }
}

impl From<Problem> for RdsError {
    fn from((field, message): Problem) -> Self {
        Self::InvalidField { field, message }
    }
}

impl From<RdsError> for AppError {
    fn from(err: RdsError) -> Self {
        match err {
            RdsError::Aws(f) => f.into(),
            RdsError::Emulator(e) => e.into(),
            RdsError::NotFound => {
                AppError::not_found("DATABASE_NOT_FOUND", "The database does not exist")
            }
            RdsError::SnapshotNotFound => {
                AppError::not_found("SNAPSHOT_NOT_FOUND", "The snapshot does not exist")
            }
            RdsError::InvalidField { field, message } => AppError::field(field, message),
            RdsError::InvalidForm(message) => AppError::form(message),
            RdsError::InvalidState(message) => {
                AppError::conflict("INVALID_DATABASE_STATE", message)
            }
            RdsError::Protected => AppError::conflict(
                "DELETION_PROTECTED",
                "The database has deletion protection. Turn it off first.",
            ),
            RdsError::Refused(message) => AppError::bad_request("AWS_VALIDATION_ERROR", message),
        }
    }
}
