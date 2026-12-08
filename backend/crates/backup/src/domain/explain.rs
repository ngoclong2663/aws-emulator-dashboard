//! `getJob`'s explanation (`web/src/server/backup/jobs.ts`): what the job's role has, and why
//! the job ended as it did.

use std::sync::LazyLock;

use regex::Regex;

use super::{
    Check, JobSummary, check,
    rules::{BACKUP_POLICY, RESTORABLE, name_of_arn},
};

static DENIED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"is not authorized to perform: ([a-z0-9-]+:[A-Za-z0-9]+)").expect("a valid pattern")
});
static NOT_FOUND: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)Requested resource not found|not found").expect("a valid pattern")
});
static NO_RESTORE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)performs no restore").expect("a valid pattern"));
static EXISTS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)already exists").expect("a valid pattern"));

/// What IAM said about the job's role: None when there is no role ARN; `trust` is None when
/// the role doesn't exist, else its decoded trust policy.
pub struct RoleFacts {
    pub name: String,
    pub trust: Option<String>,
    pub attached: Vec<String>,
}

/// `roleChecks`' answer.
pub struct RoleChecks {
    pub checks: Vec<Check>,
    pub name: String,
}

/// `roleChecks`: whether the role exists, trusts AWS Backup, and carries `policy`. `enforced`:
/// whether the emulator checks the role for this kind of job.
pub fn role_checks(facts: Option<RoleFacts>, policy: &str, enforced: bool) -> RoleChecks {
    let mut checks = Vec::new();
    let Some(f) = facts else {
        return RoleChecks {
            checks,
            name: String::new(),
        };
    };
    let name = f.name;
    let Some(trust) = f.trust else {
        checks.push(check(
            "Role",
            if enforced { "fail" } else { "info" },
            format!(
                "Role {name} doesn't exist.{}",
                if enforced {
                    ""
                } else {
                    " The emulator doesn't check a restore's role; AWS would refuse the job."
                }
            ),
        ));
        return RoleChecks { checks, name };
    };
    checks.push(if trust.contains("backup.amazonaws.com") {
        check(
            "Trust",
            "pass",
            format!("Role {name} trusts backup.amazonaws.com."),
        )
    } else {
        check(
            "Trust",
            "fail",
            format!(
                "Role {name} doesn't trust backup.amazonaws.com. The emulator doesn't check trust; on AWS the job would fail. Add backup.amazonaws.com to its trust policy."
            ),
        )
    });
    let has_policy = f.attached.iter().any(|p| p == policy);
    checks.push(if has_policy {
        check("Permissions", "pass", format!("Role {name} has {policy}."))
    } else {
        check(
            "Permissions",
            if enforced { "fail" } else { "info" },
            format!(
                "Role {name} doesn't have {policy}{}.{}",
                if f.attached.is_empty() {
                    String::new()
                } else {
                    format!(" (it has {})", f.attached.join(", "))
                },
                if enforced {
                    ""
                } else {
                    " The emulator doesn't check a restore's permissions; AWS does."
                }
            ),
        )
    });
    RoleChecks { checks, name }
}

/// A verdict and its checks.
pub type Explained = (String, Vec<Check>);

const RUNNING: &str = "Running: choose Refresh in a moment.";

/// `explainBackup`.
pub fn explain_backup(j: &JobSummary, role: RoleChecks) -> Explained {
    let mut checks = role.checks;
    let kind = j.resource_type.as_deref().unwrap_or_default();
    let vault = j.vault.as_deref().unwrap_or("null");
    if j.state == "COMPLETED" {
        if RESTORABLE.contains(&kind) {
            checks.push(check(
                "Recovery point",
                "pass",
                format!("Saved in {vault}: it can be restored to a new table."),
            ));
            return (
                format!(
                    "Backed up {} to {vault}.",
                    j.resource_name.as_deref().unwrap_or("null")
                ),
                checks,
            );
        }
        checks.push(check(
            "Emulator",
            "info",
            format!(
                "The emulator records a {kind} backup but stores no data (0 bytes) and can't restore it. AWS would."
            ),
        ));
        return (
            format!(
                "Completed, but the emulator keeps no data for {kind} backups: only DynamoDB backups can be restored here."
            ),
            checks,
        );
    }
    let message = j.message.clone().unwrap_or_default();
    if let Some(c) = DENIED.captures(&message) {
        let action = c[1].to_owned();
        checks.push(check("Error", "fail", message));
        return (
            format!(
                "Role {} may not call {action}. Attach {BACKUP_POLICY} to it, then back up again.",
                role.name
            ),
            checks,
        );
    }
    if NOT_FOUND.is_match(&message) {
        checks.push(check("Resource", "fail", message));
        return (
            format!(
                "{} doesn't exist: there was nothing to back up. Check the ARN.",
                j.resource_name.as_deref().unwrap_or("The resource")
            ),
            checks,
        );
    }
    if matches!(j.state.as_str(), "FAILED" | "ABORTED" | "EXPIRED") {
        let why = if message.is_empty() {
            j.state.clone()
        } else {
            message
        };
        checks.push(check("Error", "fail", why.clone()));
        return (format!("Failed: {why}."), checks);
    }
    (RUNNING.to_owned(), checks)
}

/// `explainRestore`.
pub fn explain_restore(j: &JobSummary, role: RoleChecks) -> Explained {
    let mut checks = role.checks;
    let message = j.message.clone().unwrap_or_default();
    let created = j
        .created_resource_arn
        .as_deref()
        .filter(|a| !a.is_empty())
        .map_or_else(|| "null".to_owned(), name_of_arn);
    if j.state == "COMPLETED" {
        checks.push(check(
            "Restored",
            "pass",
            format!("New table {created}, with the items the backup held."),
        ));
        return (
            format!(
                "Restored {} to a new table, {created}.",
                j.resource_name.as_deref().unwrap_or("null")
            ),
            checks,
        );
    }
    if NO_RESTORE.is_match(&message) {
        checks.push(check("Emulator", "fail", message));
        return (
            format!(
                "The emulator restores only DynamoDB recovery points; AWS would restore this {} one. Test the restore on AWS.",
                j.resource_type.as_deref().unwrap_or_default()
            ),
            checks,
        );
    }
    if EXISTS.is_match(&message) {
        checks.push(check("Table", "fail", message));
        return (
            "A table with the target name already exists: a restore always makes a new table. Pick a name that isn't taken.".to_owned(),
            checks,
        );
    }
    if matches!(j.state.as_str(), "FAILED" | "ABORTED") {
        let why = if message.is_empty() {
            j.state.clone()
        } else {
            message
        };
        checks.push(check("Error", "fail", why.clone()));
        return (format!("Failed: {why}."), checks);
    }
    (RUNNING.to_owned(), checks)
}

/// A copy job's verdict and checks.
pub fn explain_copy(j: &JobSummary, role: RoleChecks) -> Explained {
    let mut checks = role.checks;
    let verdict = match j.state.as_str() {
        "COMPLETED" => format!(
            "Copied the recovery point from {} to {}.",
            j.vault.as_deref().unwrap_or("null"),
            j.target_vault.as_deref().unwrap_or("null")
        ),
        "FAILED" => format!(
            "Failed: {}.",
            j.message.as_deref().unwrap_or("the copy failed")
        ),
        _ => RUNNING.to_owned(),
    };
    if j.state == "FAILED"
        && let Some(m) = j.message.as_deref()
    {
        checks.push(check("Error", "fail", m));
    }
    (verdict, checks)
}
