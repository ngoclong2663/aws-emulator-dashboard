use std::sync::LazyLock;

use cloudwatch::error::CloudWatchError;
use regex::Regex;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum AutoScalingError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// Reading the alarms failed other than through an AWS call.
    #[error(transparent)]
    CloudWatch(CloudWatchError),
    /// DescribeAutoScalingGroups answers an unknown name with an empty list.
    #[error("The Auto Scaling group does not exist")]
    GroupNotFound,
}

impl From<CloudWatchError> for AutoScalingError {
    fn from(err: CloudWatchError) -> Self {
        match err {
            CloudWatchError::Aws(f) => Self::Aws(f),
            CloudWatchError::Emulator(e) => Self::Emulator(e),
            other => Self::CloudWatch(other),
        }
    }
}

static GROUP_MISSING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)AutoScalingGroup name not found|^Group [^\n\r\u{2028}\u{2029}]+ not found")
        .expect("a valid pattern")
});
static POLICY_MISSING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^Policy [^\n\r\u{2028}\u{2029}]+ not found").expect("a valid pattern")
});
static HOOK_MISSING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)No Lifecycle Hook found").expect("a valid pattern"));
static SCHEDULED_MISSING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)Scheduled action name not found").expect("a valid pattern"));

/// The first line of the message, trimmed.
fn first_line(message: &str) -> &str {
    js_trim(message.split('\n').next().unwrap_or_default())
}

fn or(message: &str, fallback: &str) -> String {
    if message.is_empty() {
        fallback.to_owned()
    } else {
        message.to_owned()
    }
}

/// Auto Scaling answers most refusals with ValidationError: the message says which.
fn mapped(f: AwsFailure) -> AppError {
    let message = first_line(&f.message).to_owned();
    match f.code.as_deref().unwrap_or_default() {
        "ValidationError" => {
            if GROUP_MISSING.is_match(&message) {
                AppError::not_found("GROUP_NOT_FOUND", "The Auto Scaling group does not exist")
            } else if POLICY_MISSING.is_match(&message) {
                AppError::not_found("POLICY_NOT_FOUND", "The scaling policy does not exist")
            } else if HOOK_MISSING.is_match(&message) {
                AppError::not_found("HOOK_NOT_FOUND", "The lifecycle hook does not exist")
            } else if SCHEDULED_MISSING.is_match(&message) {
                AppError::not_found(
                    "SCHEDULED_ACTION_NOT_FOUND",
                    "The scheduled action does not exist",
                )
            } else {
                AppError::bad_request(
                    "AWS_VALIDATION_ERROR",
                    or(&message, "Auto Scaling refused the request"),
                )
            }
        }
        "AlreadyExists" | "AlreadyExistsFault" => AppError::conflict(
            "GROUP_EXISTS",
            "An Auto Scaling group with this name already exists",
        ),
        "ScalingActivityInProgress"
        | "ScalingActivityInProgressFault"
        | "ResourceInUse"
        | "ResourceInUseFault"
        | "InstanceRefreshInProgress"
        | "InstanceRefreshInProgressFault" => AppError::conflict(
            "SCALING_IN_PROGRESS",
            or(&message, "A scaling activity is in progress"),
        ),
        "ActiveInstanceRefreshNotFound" | "ActiveInstanceRefreshNotFoundFault" => {
            AppError::bad_request(
                "AWS_VALIDATION_ERROR",
                or(&message, "No instance refresh is in progress"),
            )
        }
        "LimitExceeded" | "LimitExceededFault" => AppError::bad_request(
            "AWS_VALIDATION_ERROR",
            or(&message, "An Auto Scaling limit was reached"),
        ),
        _ => f.into(),
    }
}

impl From<AutoScalingError> for AppError {
    fn from(err: AutoScalingError) -> Self {
        match err {
            AutoScalingError::Aws(f) => mapped(f),
            AutoScalingError::Emulator(e) => e.into(),
            AutoScalingError::CloudWatch(e) => e.into(),
            AutoScalingError::GroupNotFound => {
                AppError::not_found("GROUP_NOT_FOUND", "The Auto Scaling group does not exist")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failure(code: &str, message: &str) -> AppError {
        AppError::from(AutoScalingError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        }))
    }

    #[test]
    fn maps_auto_scaling_refusals() {
        let cases = [
            (
                "ValidationError",
                "AutoScalingGroup name not found - x",
                "GROUP_NOT_FOUND",
            ),
            ("ValidationError", "Group g not found", "GROUP_NOT_FOUND"),
            ("ValidationError", "Policy p not found", "POLICY_NOT_FOUND"),
            (
                "ValidationError",
                "No Lifecycle Hook found with name h",
                "HOOK_NOT_FOUND",
            ),
            (
                "ValidationError",
                "Scheduled action name not found - s",
                "SCHEDULED_ACTION_NOT_FOUND",
            ),
            (
                "ValidationError",
                "Metric value must be specified",
                "AWS_VALIDATION_ERROR",
            ),
            ("AlreadyExists", "exists", "GROUP_EXISTS"),
            ("ResourceInUse", "has instances", "SCALING_IN_PROGRESS"),
            (
                "ScalingActivityInProgress",
                "cooldown",
                "SCALING_IN_PROGRESS",
            ),
        ];
        for (code, message, want) in cases {
            assert_eq!(failure(code, message).code, want, "{code}: {message}");
        }
        let e = failure("ValidationError", " Bad value \nmore");
        assert_eq!(e.message, "Bad value");
        assert_eq!(
            failure("ValidationError", "").message,
            "Auto Scaling refused the request"
        );
    }
}
