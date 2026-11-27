use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::KeyType;

#[derive(Debug, thiserror::Error)]
pub enum DynamoDbError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("{0}")]
    Invalid(String),
    #[error("the index {0} does not exist")]
    IndexNotFound(String),
    #[error("the item needs {attribute} as type {kind:?}")]
    MissingKey { attribute: String, kind: KeyType },
}

impl From<DynamoDbError> for AppError {
    fn from(err: DynamoDbError) -> Self {
        match err {
            DynamoDbError::Aws(f) => f.into(),
            DynamoDbError::Emulator(e) => e.into(),
            DynamoDbError::Invalid(message) => AppError::validation(message),
            DynamoDbError::IndexNotFound(name) => AppError::not_found(
                "INDEX_NOT_FOUND",
                format!("The index {name} does not exist"),
            ),
            DynamoDbError::MissingKey { attribute, kind } => {
                let kind = format!("{kind:?}");
                AppError::bad_request(
                    "MISSING_KEY",
                    format!("The item needs {attribute} as type {kind}"),
                )
                .with_details(json!({ "attribute": attribute, "type": kind }))
            }
        }
    }
}
