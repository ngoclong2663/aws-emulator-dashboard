//! AWS Backup's errors, mapped as `web/src/server/backup/shared.ts` does. The error type is
//! CloudTrail's ([`AuditError`]).

use std::sync::LazyLock;

pub use cloudtrail::error::AuditError;
use cloudtrail::error::message_or;
use regex::Regex;
use shared::error::AppError;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static INSUFFICIENT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)Insufficient privileges"));
static NOT_EMPTY: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)still holds .* recovery point"));
static LOCKED: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)configured with Lock"));
static HAS_SELECTIONS: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)selections must be deleted"));
static NO_JOB: LazyLock<Regex> =
    LazyLock::new(|| re(r"(?i)Cannot find (Backup|restore) job|Copy job not found"));
static NO_POINT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)Cannot find recovery point"));
static NO_PLAN: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"(?i)Invalid Backup plan ID|backup plan does not exist|Failed reading Backup plan|does not name a backup plan|Cannot find Backup plan with ID",
    )
});
static NO_SELECTION: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)Invalid Backup selection ID"));
static NO_VAULT: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)Backup vault .* not found"));

/// RECOVERY_POINT_NOT_FOUND.
pub fn no_recovery_point() -> AuditError {
    AuditError::Refused(AppError::not_found(
        "RECOVERY_POINT_NOT_FOUND",
        "The recovery point does not exist",
    ))
}

/// `backup(work)`: AWS Backup's errors, as the console's.
pub fn backup(err: AuditError) -> AuditError {
    let AuditError::Aws(f) = &err else {
        return err;
    };
    let message = message_or(f, "AWS Backup refused the request");
    let code = f.code.as_deref().unwrap_or_default();
    let refused = if code == "AlreadyExistsException" {
        AppError::conflict(
            "VAULT_EXISTS",
            "A backup vault with this name already exists",
        )
    } else if code == "AccessDeniedException" && INSUFFICIENT.is_match(&message) {
        // The emulator answers AccessDenied for a vault that doesn't exist.
        AppError::not_found("VAULT_NOT_FOUND", "The backup vault does not exist")
    } else if NOT_EMPTY.is_match(&message) {
        AppError::conflict("VAULT_NOT_EMPTY", message)
    } else if LOCKED.is_match(&message) {
        AppError::conflict(
            "VAULT_LOCKED",
            "The vault is locked: its recovery points can't be deleted before their retention ends",
        )
    } else if HAS_SELECTIONS.is_match(&message) {
        AppError::conflict(
            "PLAN_HAS_SELECTIONS",
            "Delete the plan's resource assignments first",
        )
    } else if NO_JOB.is_match(&message) {
        AppError::not_found("JOB_NOT_FOUND", "The job does not exist")
    } else if NO_POINT.is_match(&message) {
        return no_recovery_point();
    } else if NO_PLAN.is_match(&message) {
        AppError::not_found("PLAN_NOT_FOUND", "The backup plan does not exist")
    } else if NO_SELECTION.is_match(&message) {
        AppError::not_found(
            "SELECTION_NOT_FOUND",
            "The resource assignment does not exist",
        )
    } else if NO_VAULT.is_match(&message) {
        AppError::not_found("VAULT_NOT_FOUND", message)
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

    fn mapped(code: &str, message: &str) -> AppError {
        backup(AuditError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        }))
        .into()
    }

    #[test]
    fn maps_backup_refusals() {
        let cases = [
            ("AlreadyExistsException", "x", "VAULT_EXISTS", 409),
            (
                "AccessDeniedException",
                "Insufficient privileges to perform this action.",
                "VAULT_NOT_FOUND",
                404,
            ),
            (
                "InvalidRequestException",
                "Backup vault p26 still holds 1 recovery point(s); a",
                "VAULT_NOT_EMPTY",
                409,
            ),
            (
                "InvalidRequestException",
                "RecoveryPoint cannot be deleted (Backup vault configured with Lock)",
                "VAULT_LOCKED",
                409,
            ),
            (
                "ResourceNotFoundException",
                "Cannot find Backup job x",
                "JOB_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "Copy job not found",
                "JOB_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "Cannot find recovery point x",
                "RECOVERY_POINT_NOT_FOUND",
                404,
            ),
            (
                "InvalidParameterValueException",
                "Invalid Backup plan ID",
                "PLAN_NOT_FOUND",
                404,
            ),
            (
                "InvalidParameterValueException",
                "BackupPlanId nope does not name a backup plan of this account",
                "PLAN_NOT_FOUND",
                404,
            ),
            (
                "InvalidParameterValueException",
                "Cannot find Backup plan with ID",
                "PLAN_NOT_FOUND",
                404,
            ),
            (
                "InvalidParameterValueException",
                "Invalid Backup selection ID",
                "SELECTION_NOT_FOUND",
                404,
            ),
            (
                "ResourceNotFoundException",
                "Backup vault nope not found",
                "VAULT_NOT_FOUND",
                404,
            ),
            (
                "InvalidParameterValueException",
                "Cron expression is not valid",
                "AWS_VALIDATION_ERROR",
                400,
            ),
        ];
        for (code, message, want, status) in cases {
            let e = mapped(code, message);
            assert_eq!((e.code, e.status.as_u16()), (want, status), "{message}");
        }
    }
}
