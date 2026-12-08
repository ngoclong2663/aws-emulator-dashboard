//! Step Functions errors, mapped as `web/src/server/stepfunctions/shared.ts` does.

use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum StatesError {
    /// A call whose refusals aren't the module's: the shared mapping.
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// Already decided: the code and message the console answers.
    #[error("{0}")]
    Refused(AppError),
}

impl StatesError {
    /// The AWS error code of a failed call, if it was one.
    pub fn aws_code(&self) -> Option<&str> {
        match self {
            Self::Aws(f) => f.code.as_deref(),
            _ => None,
        }
    }
}

/// The codes Step Functions refuses a request with, answered as AWS_VALIDATION_ERROR.
const VALIDATION: &[&str] = &[
    "InvalidArn",
    "InvalidName",
    "InvalidExecutionInput",
    "InvalidOutput",
    "InvalidLoggingConfiguration",
    "ValidationException",
    "AccessDeniedException",
    "StateMachineTypeNotSupported",
    "StateMachineDeleting",
    "ExecutionAlreadyExists",
    "ExecutionLimitExceeded",
    "InvalidTracingConfiguration",
    "ConflictException",
    "ServiceQuotaExceededException",
];

/// `states(work)`: Step Functions' errors, as the console's.
pub fn states(err: StatesError) -> StatesError {
    let StatesError::Aws(f) = &err else {
        return err;
    };
    let first = js_trim(f.message.split('\n').next().unwrap_or_default()).to_owned();
    let message = if first.is_empty() {
        "Step Functions refused the request".to_owned()
    } else {
        first
    };
    let refused = match f.code.as_deref().unwrap_or_default() {
        "StateMachineDoesNotExist" => AppError::not_found(
            "STATE_MACHINE_NOT_FOUND",
            "The state machine does not exist",
        ),
        "ExecutionDoesNotExist" => {
            AppError::not_found("EXECUTION_NOT_FOUND", "The execution does not exist")
        }
        "StateMachineAlreadyExists" => AppError::conflict(
            "STATE_MACHINE_EXISTS",
            "A state machine with this name already exists",
        ),
        "InvalidDefinition" => AppError::bad_request("INVALID_DEFINITION", message),
        "TaskDoesNotExist" | "InvalidToken" => {
            AppError::bad_request("TASK_TOKEN_INVALID", "No task waits for this token")
        }
        "TaskTimedOut" => AppError::conflict(
            "EXECUTION_NOT_RUNNING",
            "The task this token belongs to has ended",
        ),
        "ExecutionNotRedrivable" => AppError::conflict("EXECUTION_NOT_REDRIVABLE", message),
        code if VALIDATION.contains(&code) => {
            AppError::bad_request("AWS_VALIDATION_ERROR", message)
        }
        _ => return err,
    };
    StatesError::Refused(refused)
}

impl From<StatesError> for AppError {
    fn from(err: StatesError) -> Self {
        match err {
            StatesError::Aws(f) => f.into(),
            StatesError::Emulator(e) => e.into(),
            StatesError::Refused(e) => e,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapped(code: &str, message: &str) -> AppError {
        states(StatesError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        }))
        .into()
    }

    #[test]
    fn maps_step_functions_refusals() {
        let cases = [
            ("StateMachineDoesNotExist", "STATE_MACHINE_NOT_FOUND", 404),
            ("ExecutionDoesNotExist", "EXECUTION_NOT_FOUND", 404),
            ("StateMachineAlreadyExists", "STATE_MACHINE_EXISTS", 409),
            ("InvalidDefinition", "INVALID_DEFINITION", 400),
            ("InvalidToken", "TASK_TOKEN_INVALID", 400),
            ("TaskDoesNotExist", "TASK_TOKEN_INVALID", 400),
            ("TaskTimedOut", "EXECUTION_NOT_RUNNING", 409),
            ("ExecutionNotRedrivable", "EXECUTION_NOT_REDRIVABLE", 409),
            ("InvalidArn", "AWS_VALIDATION_ERROR", 400),
            ("ThrottlingException", "AWS_CLIENT_ERROR", 400),
        ];
        for (code, want, status) in cases {
            let e = mapped(code, " first line \nsecond");
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{code}");
        }
        assert_eq!(mapped("InvalidArn", " a \nb").message, "a");
        assert_eq!(
            mapped("InvalidArn", "").message,
            "Step Functions refused the request"
        );
    }
}
