//! Cognito errors, mapped as `web/src/server/cognito/shared.ts` does.

use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum CognitoError {
    /// A call whose refusals aren't mapped here: the shared mapping.
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// Already decided: the code and message the console answers.
    #[error("{0}")]
    Refused(AppError),
}

impl CognitoError {
    pub fn code(&self) -> &str {
        match self {
            Self::Aws(f) => f.code.as_deref().unwrap_or_default(),
            _ => "",
        }
    }

    /// `messageOf`: the first line, trimmed.
    pub fn message(&self) -> String {
        match self {
            Self::Aws(f) => message_of(&f.message),
            Self::Emulator(e) => message_of(&e.to_string()),
            Self::Refused(e) => e.message.clone(),
        }
    }
}

/// `messageOf`: the first line of an error's message, trimmed.
pub fn message_of(message: &str) -> String {
    js_trim(message.split('\n').next().unwrap_or_default()).to_owned()
}

/// What a ResourceNotFoundException means where the call was made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Missing {
    Pool,
    Client,
    Group,
    IdentityPool,
}

impl Missing {
    fn code(self) -> &'static str {
        match self {
            Self::Pool => "POOL_NOT_FOUND",
            Self::Client => "CLIENT_NOT_FOUND",
            Self::Group => "GROUP_NOT_FOUND",
            Self::IdentityPool => "IDENTITY_POOL_NOT_FOUND",
        }
    }
}

/// The codes Cognito refuses a request with, answered as AWS_VALIDATION_ERROR.
const VALIDATION: &[&str] = &[
    "InvalidParameterException",
    "InvalidParameterCombinationException",
    "LimitExceededException",
    "NotAuthorizedException",
    "InvalidOAuthFlowException",
    "ScopeDoesNotExistException",
    "ConcurrentModificationException",
    "TooManyRequestsException",
    "InvalidLambdaResponseException",
    "UnsupportedUserStateException",
    "UserLambdaValidationException",
    "UnexpectedLambdaException",
    "ResourceConflictException",
    "InvalidUserPoolConfigurationException",
    "ValidationException",
    "ResourceInUseException",
];

/// `cognito(work, missing)`: Cognito's errors, as the console's.
pub fn cognito(err: CognitoError, missing: Missing) -> CognitoError {
    let CognitoError::Aws(f) = &err else {
        return err;
    };
    let first = message_of(&f.message);
    let message = if first.is_empty() {
        "Cognito refused the request".to_owned()
    } else {
        first
    };
    let refused = match f.code.as_deref().unwrap_or_default() {
        "ResourceNotFoundException" => {
            // The message says which: "User pool … does not exist.", "User pool client does not
            // exist.", "Group not found.", "IdentityPool '…' not found."
            if message.starts_with("User pool client") {
                AppError::not_found("CLIENT_NOT_FOUND", "The app client does not exist")
            } else if message.starts_with("User pool ") {
                AppError::not_found("POOL_NOT_FOUND", "The user pool does not exist")
            } else if message.starts_with("Group") {
                AppError::not_found("GROUP_NOT_FOUND", "The group does not exist")
            } else if message.starts_with("IdentityPool") {
                AppError::not_found(
                    "IDENTITY_POOL_NOT_FOUND",
                    "The identity pool does not exist",
                )
            } else {
                AppError::not_found(missing.code(), message)
            }
        }
        "UserNotFoundException" => AppError::not_found("USER_NOT_FOUND", "The user does not exist"),
        "UsernameExistsException" | "AliasExistsException" => {
            AppError::conflict("USER_EXISTS", message)
        }
        "GroupExistsException" => {
            AppError::conflict("GROUP_EXISTS", "A group with this name already exists")
        }
        "InvalidPasswordException" => AppError::bad_request("PASSWORD_POLICY", message),
        code if VALIDATION.contains(&code) => {
            AppError::bad_request("AWS_VALIDATION_ERROR", message)
        }
        _ => return err,
    };
    CognitoError::Refused(refused)
}

/// `cognito(work)` with the default meaning: the user pool.
pub fn pool_err(err: CognitoError) -> CognitoError {
    cognito(err, Missing::Pool)
}

impl From<CognitoError> for AppError {
    fn from(err: CognitoError) -> Self {
        match err {
            CognitoError::Aws(f) => f.into(),
            CognitoError::Emulator(e) => e.into(),
            CognitoError::Refused(e) => e,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapped(code: &str, message: &str, missing: Missing) -> AppError {
        cognito(
            CognitoError::Aws(AwsFailure {
                code: Some(code.to_owned()),
                status: Some(400),
                message: message.to_owned(),
                network: false,
            }),
            missing,
        )
        .into()
    }

    #[test]
    fn maps_cognito_refusals() {
        let cases = [
            (
                "ResourceNotFoundException",
                "User pool client does not exist.",
                "CLIENT_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "User pool us-east-1_x does not exist.",
                "POOL_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "Group not found.",
                "GROUP_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "IdentityPool 'x' not found.",
                "IDENTITY_POOL_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "Something else",
                "GROUP_NOT_FOUND",
                404,
            ),
            ("UserNotFoundException", "x", "USER_NOT_FOUND", 404),
            ("UsernameExistsException", "x", "USER_EXISTS", 409),
            ("AliasExistsException", "x", "USER_EXISTS", 409),
            ("GroupExistsException", "x", "GROUP_EXISTS", 409),
            ("InvalidPasswordException", "x", "PASSWORD_POLICY", 400),
            ("NotAuthorizedException", "x", "AWS_VALIDATION_ERROR", 400),
            ("ThrottlingException", "x", "AWS_CLIENT_ERROR", 400),
        ];
        for (code, message, want, status) in cases {
            let e = mapped(code, message, Missing::Group);
            assert_eq!(
                (e.code, e.status.as_u16()),
                (want, status),
                "{code} {message}"
            );
        }
        assert_eq!(
            mapped("ResourceNotFoundException", " Odd \nmore", Missing::Pool).message,
            "Odd"
        );
        assert_eq!(
            mapped("InvalidParameterException", "", Missing::Pool).message,
            "Cognito refused the request"
        );
    }
}
