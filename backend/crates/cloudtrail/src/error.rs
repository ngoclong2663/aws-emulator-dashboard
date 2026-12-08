//! CloudTrail's errors, mapped as `web/src/server/cloudtrail/shared.ts` does. AWS Config (the
//! `awsconfig` crate) shares the error type, with its own mapping.

use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum AuditError {
    /// A call whose refusals aren't mapped here: the shared mapping.
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// Already decided: the code and message the console answers.
    #[error("{0}")]
    Refused(AppError),
}

impl AuditError {
    /// The AWS error code of a failed call (`codeOf`), or "".
    pub fn code(&self) -> &str {
        match self {
            Self::Aws(f) => f.code.as_deref().unwrap_or_default(),
            _ => "",
        }
    }

    /// The console's error code, once decided.
    pub fn refused_code(&self) -> Option<&'static str> {
        match self {
            Self::Refused(e) => Some(e.code),
            _ => None,
        }
    }

    /// `messageOf`: the first line of the error's message, trimmed.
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

/// The message of an AWS refusal, or `fallback` when it has none.
pub fn message_or(f: &AwsFailure, fallback: &str) -> String {
    let first = message_of(&f.message);
    if first.is_empty() {
        fallback.to_owned()
    } else {
        first
    }
}

/// `trail(work)`: CloudTrail's errors, as the console's.
pub fn trail(err: AuditError) -> AuditError {
    let AuditError::Aws(f) = &err else {
        return err;
    };
    let message = message_or(f, "CloudTrail refused the request");
    let refused = match f.code.as_deref().unwrap_or_default() {
        "TrailNotFoundException" => {
            AppError::not_found("TRAIL_NOT_FOUND", "The trail does not exist")
        }
        "TrailAlreadyExistsException" => {
            AppError::conflict("TRAIL_EXISTS", "A trail with this name already exists")
        }
        "S3BucketDoesNotExistException" => AppError::not_found("BUCKET_NOT_FOUND", message),
        "InsufficientS3BucketPolicyException" => {
            AppError::bad_request("BUCKET_POLICY_MISSING", message)
        }
        code if code.ends_with("Exception") => {
            AppError::bad_request("AWS_VALIDATION_ERROR", message)
        }
        _ => return err,
    };
    AuditError::Refused(refused)
}

impl From<AuditError> for AppError {
    fn from(err: AuditError) -> Self {
        match err {
            AuditError::Aws(f) => f.into(),
            AuditError::Emulator(e) => e.into(),
            AuditError::Refused(e) => e,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn failure(code: &str, message: &str) -> AuditError {
        AuditError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        })
    }

    #[test]
    fn maps_cloudtrail_refusals() {
        let cases = [
            ("TrailNotFoundException", "TRAIL_NOT_FOUND", 404),
            ("TrailAlreadyExistsException", "TRAIL_EXISTS", 409),
            ("S3BucketDoesNotExistException", "BUCKET_NOT_FOUND", 404),
            (
                "InsufficientS3BucketPolicyException",
                "BUCKET_POLICY_MISSING",
                400,
            ),
            ("InvalidTrailNameException", "AWS_VALIDATION_ERROR", 400),
            ("ThrottlingException", "AWS_VALIDATION_ERROR", 400),
            ("NoSuchBucket", "BUCKET_NOT_FOUND", 404),
        ];
        for (code, want, status) in cases {
            let e: AppError = trail(failure(code, " first \nsecond")).into();
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{code}");
        }
        let e: AppError = trail(failure("InsufficientS3BucketPolicyException", "")).into();
        assert_eq!(e.message, "CloudTrail refused the request");
        let e: AppError = trail(failure("S3BucketDoesNotExistException", " a \nb")).into();
        assert_eq!(e.message, "a");
    }
}
