use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};
use sns::error::SnsError;

#[derive(Debug, thiserror::Error)]
pub enum CloudWatchError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// Reading an action's topic failed, other than the topic missing.
    #[error(transparent)]
    Sns(#[from] SnsError),
    #[error("The alarm does not exist")]
    AlarmNotFound,
    #[error("A composite alarm has this name")]
    AlarmExists,
}

/// The first line of CloudWatch's message, or a general one.
fn refusal(message: &str) -> String {
    let line = js_trim(message.split('\n').next().unwrap_or_default());
    if line.is_empty() {
        "CloudWatch refused the request".to_owned()
    } else {
        line.to_owned()
    }
}

impl From<CloudWatchError> for AppError {
    fn from(err: CloudWatchError) -> Self {
        let message = err.to_string();
        match err {
            CloudWatchError::Aws(f) => match f.code.as_deref().unwrap_or_default() {
                "ResourceNotFound" | "ResourceNotFoundException" => {
                    AppError::not_found("ALARM_NOT_FOUND", "The alarm does not exist")
                }
                "InvalidParameterValue"
                | "InvalidParameterValueException"
                | "InvalidParameterCombination"
                | "MissingParameter"
                | "ValidationError"
                | "LimitExceeded" => {
                    AppError::bad_request("AWS_VALIDATION_ERROR", refusal(&f.message))
                }
                _ => f.into(),
            },
            CloudWatchError::Emulator(e) => e.into(),
            CloudWatchError::Sns(e) => e.into(),
            CloudWatchError::AlarmNotFound => AppError::not_found("ALARM_NOT_FOUND", message),
            CloudWatchError::AlarmExists => AppError::conflict("ALARM_EXISTS", message),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::refusal;

    #[test]
    fn keeps_the_first_line() {
        assert_eq!(refusal(" Bad value \nmore"), "Bad value");
        assert_eq!(refusal(""), "CloudWatch refused the request");
    }
}
