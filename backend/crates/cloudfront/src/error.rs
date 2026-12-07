use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::rules;

#[derive(Debug, thiserror::Error)]
pub enum CloudFrontError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The distribution does not exist")]
    DistributionNotFound,
    #[error("The function does not exist")]
    FunctionNotFound,
    #[error("{0}")]
    Busy(String),
    #[error("{0}")]
    Invalid(String),
    #[error(
        "The distribution answers only inside the emulator's container. Run the command, or start the console with make console."
    )]
    Unreachable { command: String },
    #[error(
        "The emulator certificate was rejected. Restart the console after restarting the emulator."
    )]
    Certificate,
    #[error("{0}")]
    Internal(String),
}

impl CloudFrontError {
    /// CloudFront's errors, in the console's words.
    pub fn worded(self) -> Self {
        let Self::Aws(f) = self else {
            return self;
        };
        let message = rules::first_line(&f.message);
        let or = |fallback: &str| {
            if message.is_empty() {
                fallback.to_owned()
            } else {
                message.clone()
            }
        };
        match f.code.as_deref().unwrap_or_default() {
            "NoSuchDistribution" => Self::DistributionNotFound,
            "NoSuchFunctionExists" | "EntityNotFound" => Self::FunctionNotFound,
            "PreconditionFailed" | "InvalidIfMatchVersion" | "IllegalUpdate" => {
                Self::Busy(or("The distribution changed meanwhile: try again"))
            }
            code if code == "InvalidArgument"
                || code.starts_with("TooMany")
                || code == "TestFunctionFailed" =>
            {
                Self::Invalid(or("CloudFront refused the request"))
            }
            _ => Self::Aws(f),
        }
    }
}

impl From<CloudFrontError> for AppError {
    fn from(err: CloudFrontError) -> Self {
        let message = err.to_string();
        match err {
            CloudFrontError::Aws(f) => f.into(),
            CloudFrontError::Emulator(e) => e.into(),
            CloudFrontError::DistributionNotFound => {
                AppError::not_found("DISTRIBUTION_NOT_FOUND", message)
            }
            CloudFrontError::FunctionNotFound => AppError::not_found("FUNCTION_NOT_FOUND", message),
            CloudFrontError::Busy(_) => AppError::conflict("DISTRIBUTION_BUSY", message),
            CloudFrontError::Invalid(_) => AppError::bad_request("AWS_VALIDATION_ERROR", message),
            CloudFrontError::Unreachable { command } => {
                AppError::unavailable("DISTRIBUTION_UNREACHABLE", message)
                    .with_details(json!({ "command": command }))
            }
            CloudFrontError::Certificate => AppError::unavailable("EMULATOR_TLS_ERROR", message),
            CloudFrontError::Internal(m) => AppError::internal(std::io::Error::other(m)),
        }
    }
}
