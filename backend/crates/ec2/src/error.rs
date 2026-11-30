use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::rules::FieldError;

#[derive(Debug, thiserror::Error)]
pub enum Ec2Error {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the instance does not exist")]
    InstanceNotFound,
    #[error("the launch template does not exist")]
    TemplateNotFound,
    #[error("the key pair does not exist")]
    KeyPairNotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
}

impl Ec2Error {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }

    /// Turns EC2's "no such thing" into an error on the form field.
    pub fn or_field(self, code_prefix: &str, field: &'static str, message: &str) -> Self {
        match &self {
            Self::Aws(f)
                if f.code
                    .as_deref()
                    .is_some_and(|c| c.starts_with(code_prefix)) =>
            {
                Self::field(field, message)
            }
            _ => self,
        }
    }
}

impl From<FieldError> for Ec2Error {
    fn from((field, message): FieldError) -> Self {
        Self::InvalidField { field, message }
    }
}

impl From<Ec2Error> for AppError {
    fn from(err: Ec2Error) -> Self {
        match err {
            Ec2Error::Aws(f) => f.into(),
            Ec2Error::Emulator(e) => e.into(),
            Ec2Error::InstanceNotFound => {
                AppError::not_found("INSTANCE_NOT_FOUND", "The instance does not exist")
            }
            Ec2Error::TemplateNotFound => AppError::not_found(
                "LAUNCH_TEMPLATE_NOT_FOUND",
                "The launch template does not exist",
            ),
            Ec2Error::KeyPairNotFound => {
                AppError::not_found("KEY_PAIR_NOT_FOUND", "The key pair does not exist")
            }
            Ec2Error::InvalidField { field, message } => {
                AppError::bad_request("VALIDATION_FAILED", message.clone())
                    .with_details(json!({ "fields": { field: [message] } }))
            }
        }
    }
}
