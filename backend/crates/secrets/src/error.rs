use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum SecretsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
}

impl SecretsError {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }
}

impl From<SecretsError> for AppError {
    fn from(err: SecretsError) -> Self {
        match err {
            SecretsError::Aws(f) => from_aws(f),
            SecretsError::Emulator(e) => e.into(),
            SecretsError::InvalidField { field, message } => {
                AppError::bad_request("VALIDATION_FAILED", message.clone())
                    .with_details(json!({ "fields": { field: [message] } }))
            }
        }
    }
}

/// Secrets Manager shares error names with other services (DynamoDB also throws
/// ResourceNotFoundException), so its errors are mapped here and not in `shared`.
fn from_aws(f: AwsFailure) -> AppError {
    let message = f.message.to_lowercase();
    let error = match f.code.as_deref().unwrap_or("") {
        "ResourceNotFoundException" if message.contains("secret value for") => AppError::not_found(
            "SECRET_VALUE_NOT_FOUND",
            "The secret has no value at this stage",
        ),
        "ResourceNotFoundException" => {
            AppError::not_found("SECRET_NOT_FOUND", "The secret does not exist")
        }
        "ResourceExistsException" => AppError::conflict(
            "SECRET_ALREADY_EXISTS",
            "A secret with this name already exists",
        ),
        "InvalidRequestException"
            if message.contains("marked for deletion")
                || message.contains("scheduled for deletion") =>
        {
            AppError::conflict(
                "SECRET_SCHEDULED_FOR_DELETION",
                "The secret is scheduled for deletion. Restore it first.",
            )
        }
        "InvalidRequestException" | "InvalidParameterException" => {
            AppError::bad_request("AWS_VALIDATION_ERROR", f.message.clone())
        }
        _ => return f.into(),
    };
    error.with_source(f)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(aws_code: &str, message: &str) -> &'static str {
        AppError::from(SecretsError::Aws(AwsFailure {
            code: Some(aws_code.into()),
            status: Some(400),
            message: message.into(),
            network: false,
        }))
        .code
    }

    #[test]
    fn maps_errors_shared_with_other_services() {
        let not_found = "ResourceNotFoundException";
        assert_eq!(
            code(
                not_found,
                "Secrets Manager can't find the specified secret."
            ),
            "SECRET_NOT_FOUND"
        );
        assert_eq!(
            code(
                not_found,
                "Secrets Manager can't find the specified secret value for staging label: AWSPREVIOUS"
            ),
            "SECRET_VALUE_NOT_FOUND"
        );
        let invalid = "InvalidRequestException";
        assert_eq!(
            code(invalid, "the secret because it was marked for deletion."),
            "SECRET_SCHEDULED_FOR_DELETION"
        );
        assert_eq!(code(invalid, "No Lambda"), "AWS_VALIDATION_ERROR");
    }
}
