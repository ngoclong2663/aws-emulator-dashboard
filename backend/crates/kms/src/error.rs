use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::rules;

#[derive(Debug, thiserror::Error)]
pub enum KmsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The key or alias does not exist")]
    KeyNotFound,
    #[error("The key is disabled: {0}")]
    KeyDisabled(String),
    #[error("The key is pending deletion: cancel the deletion to use it. ({0})")]
    KeyPendingDeletion(String),
    #[error("{0}")]
    KeyInvalidState(String),
    #[error(
        "KMS can't decrypt this: it wasn't made by a key here, it was changed, or the encryption context isn't exactly the one used to encrypt"
    )]
    InvalidCiphertext,
    #[error("{0}")]
    Invalid(String),
    #[error("AWS manages this key: it can't be disabled, rotated on demand or deleted")]
    AwsManaged,
}

impl KmsError {
    /// KMS's errors, in the console's words.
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
            "NotFoundException" => Self::KeyNotFound,
            "DisabledException" => Self::KeyDisabled(message),
            "KMSInvalidStateException" if message.to_lowercase().contains("pending deletion") => {
                Self::KeyPendingDeletion(message)
            }
            "KMSInvalidStateException" => {
                Self::KeyInvalidState(or("The key's state doesn't allow this"))
            }
            "InvalidCiphertextException" | "IncorrectKeyException" => Self::InvalidCiphertext,
            "InvalidKeyUsageException"
            | "UnsupportedOperationException"
            | "ValidationException"
            | "InvalidArnException" => Self::Invalid(or("KMS refused the request")),
            _ => Self::Aws(f),
        }
    }
}

impl From<KmsError> for AppError {
    fn from(err: KmsError) -> Self {
        let message = err.to_string();
        match err {
            KmsError::Aws(f) => f.into(),
            KmsError::Emulator(e) => e.into(),
            KmsError::KeyNotFound => AppError::not_found("KEY_NOT_FOUND", message),
            KmsError::KeyDisabled(_) => AppError::bad_request("KEY_DISABLED", message),
            KmsError::KeyPendingDeletion(_) => {
                AppError::bad_request("KEY_PENDING_DELETION", message)
            }
            KmsError::KeyInvalidState(_) => AppError::conflict("KEY_INVALID_STATE", message),
            KmsError::InvalidCiphertext => AppError::bad_request("INVALID_CIPHERTEXT", message),
            KmsError::Invalid(_) => AppError::bad_request("AWS_VALIDATION_ERROR", message),
            KmsError::AwsManaged => AppError::bad_request("AWS_MANAGED_KEY", message),
        }
    }
}
