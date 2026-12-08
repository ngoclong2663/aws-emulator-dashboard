//! Athena's errors, mapped as `web/src/server/athena/shared.ts` does. The error type is
//! CloudTrail's ([`AuditError`]).

use std::sync::LazyLock;

pub use cloudtrail::error::AuditError;
use cloudtrail::error::message_or;
use regex::Regex;
use serde_json::json;
use shared::error::AppError;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static NO_OUTPUT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)No output location provided"));
static WORKGROUP_MISSING: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)WorkGroup is not found"));
static WORKGROUP_EXISTS: LazyLock<Regex> =
    LazyLock::new(|| re(r"(?i)WorkGroup is already created"));
static SAVED_MISSING: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)NamedQuery: .* does not exist"));
static QUERY_MISSING: LazyLock<Regex> =
    LazyLock::new(|| re(r"(?i)QueryExecution .* was not found"));

/// `athena(work)`: Athena's errors, as the console's.
pub fn athena(err: AuditError) -> AuditError {
    map(err, false)
}

/// `athena(work, true)`: StartQueryExecution, whose other refusals are the statement's (the
/// emulator refuses syntax errors there).
pub fn athena_starting(err: AuditError) -> AuditError {
    map(err, true)
}

/// NO_OUTPUT_LOCATION, with the empty details the console sends.
pub fn no_output_location(message: impl Into<String>) -> AuditError {
    AuditError::Refused(
        AppError::bad_request("NO_OUTPUT_LOCATION", message).with_details(json!({})),
    )
}

fn map(err: AuditError, starting: bool) -> AuditError {
    let AuditError::Aws(f) = &err else {
        return err;
    };
    let message = message_or(f, "Athena refused the request");
    let code = f.code.as_deref().unwrap_or_default();
    if code == "InvalidRequestException" {
        if NO_OUTPUT.is_match(&message) {
            return no_output_location(
                "The workgroup has no output location for query results: pick an S3 folder for them, or set one on the workgroup",
            );
        }
        let refused = if WORKGROUP_MISSING.is_match(&message) {
            Some(AppError::not_found(
                "WORKGROUP_NOT_FOUND",
                "The workgroup does not exist",
            ))
        } else if WORKGROUP_EXISTS.is_match(&message) {
            Some(AppError::conflict(
                "WORKGROUP_EXISTS",
                "A workgroup with this name already exists",
            ))
        } else if QUERY_MISSING.is_match(&message) {
            Some(AppError::not_found(
                "QUERY_NOT_FOUND",
                "The query does not exist",
            ))
        } else if SAVED_MISSING.is_match(&message) {
            Some(AppError::not_found(
                "SAVED_QUERY_NOT_FOUND",
                "The saved query does not exist",
            ))
        } else if starting {
            Some(AppError::bad_request("SQL_REFUSED", message.clone()))
        } else {
            None
        };
        if let Some(e) = refused {
            return AuditError::Refused(e);
        }
    }
    let refused = if code == "ResourceNotFoundException" {
        AppError::not_found("SAVED_QUERY_NOT_FOUND", "The saved query does not exist")
    } else if code.ends_with("Exception") {
        AppError::bad_request("AWS_VALIDATION_ERROR", message)
    } else {
        return err;
    };
    AuditError::Refused(refused)
}

#[cfg(test)]
mod tests {
    use shared::aws::AwsFailure;

    use super::*;

    fn failure(code: &str, message: &str) -> AuditError {
        AuditError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        })
    }

    #[test]
    fn maps_athena_refusals() {
        let cases = [
            (
                "No output location provided. You did not",
                false,
                "NO_OUTPUT_LOCATION",
                400,
            ),
            ("WorkGroup is not found.", false, "WORKGROUP_NOT_FOUND", 404),
            (
                "WorkGroup is already created",
                false,
                "WORKGROUP_EXISTS",
                409,
            ),
            (
                "QueryExecution abc was not found",
                false,
                "QUERY_NOT_FOUND",
                404,
            ),
            (
                "NamedQuery: abc does not exist",
                false,
                "SAVED_QUERY_NOT_FOUND",
                404,
            ),
            (
                "line 1:1: mismatched input 'SELEC'",
                true,
                "SQL_REFUSED",
                400,
            ),
            (
                "line 1:1: mismatched input 'SELEC'",
                false,
                "AWS_VALIDATION_ERROR",
                400,
            ),
        ];
        for (message, starting, want, status) in cases {
            let e: AppError = map(failure("InvalidRequestException", message), starting).into();
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{message}");
        }
        let e: AppError = athena(failure("ResourceNotFoundException", "x")).into();
        assert_eq!(e.code, "SAVED_QUERY_NOT_FOUND");
        let e: AppError = athena(failure("NoSuchBucket", "x")).into();
        assert_eq!(e.code, "BUCKET_NOT_FOUND");
    }
}
