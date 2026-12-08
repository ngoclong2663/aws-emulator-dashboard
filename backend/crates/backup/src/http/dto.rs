//! The checks of `web/src/features/backup/schemas/backup-schemas.ts`, with Zod's messages, in the
//! same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, enum_or, list, text, text_of};
use glue::http::dto::{WholeCheck, boolean_or, text_or, whole_or};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{BackupJobBody, CopyBody, LockBody, PlanBody, RestoreBody, SelectionBody};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static VAULT_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]{2,50}$"));
static ARN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{12}:\S+$"));
static ROLE_ARN: LazyLock<Regex> = LazyLock::new(|| re(r"^arn:aws[a-z-]*:iam::\d{12}:role/\S+$"));
static PLAN_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_.-]{1,50}$"));
static CRON: LazyLock<Regex> = LazyLock::new(|| re(r"^cron\(\S+( \S+){5}\)$"));
static TABLE_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_.-]{3,255}$"));

const NAME_MESSAGE: &str = "1 to 50 letters, numbers, periods, dashes and underscores";
const TOO_BIG_128: &str = "Too big: expected string to have <=128 characters";
const KINDS: &[&str] = &["backup", "restore", "copy"];

fn vault_rules() -> [Rule<'static>; 1] {
    [Rule::Matches(
        &VAULT_NAME,
        "2 to 50 letters, numbers, dashes and underscores",
    )]
}

fn vault(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &vault_rules()).unwrap_or_default()
}

/// `arn(what)`.
fn arn(issues: &mut Issues, m: &Map<String, Value>, field: &str, message: &'static str) -> String {
    text(issues, m, field, true, &[Rule::Matches(&ARN, message)]).unwrap_or_default()
}

fn role(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "roleArn",
        true,
        &[Rule::Matches(&ROLE_ARN, "Pick a role")],
    )
    .unwrap_or_default()
}

fn plan_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Matches(&PLAN_NAME, NAME_MESSAGE)],
    )
    .unwrap_or_default()
}

/// `days` (a whole number from 0 to 36,500), with more checks; absent: `default`.
fn days(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    more: &[WholeCheck],
    default: i64,
) -> i64 {
    let mut checks: Vec<WholeCheck> = vec![
        (|v| v >= 0, "0 or more"),
        (|v| v <= 36_500, "At most 36,500 days"),
    ];
    checks.extend_from_slice(more);
    whole_or(issues, m, field, &checks, Some(default))
}

/// A plan or job ID: trimmed, 1 to 128 characters.
fn id(issues: &mut Issues, m: &Map<String, Value>, field: &str, min: &'static str) -> String {
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Min(1, min), Rule::Max(128, TOO_BIG_128)],
    )
    .unwrap_or_default()
}

pub fn vault_body(input: Option<&Value>) -> Result<String, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = vault(&mut issues, m, "name");
    issues.finish()?;
    Ok(name)
}

pub fn vault_query(q: &Value) -> Result<String, AppError> {
    vault_body(Some(q))
}

pub fn lock_body(input: Option<&Value>) -> Result<LockBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let name = vault(&mut issues, m, "name");
    let remove = boolean_or(&mut issues, m, "remove", false);
    let min_days = days(
        &mut issues,
        m,
        "minDays",
        &[(|v| v >= 1, "At least 1 day")],
        1,
    );
    let max_days = days(&mut issues, m, "maxDays", &[], 0);
    let changeable_days = days(
        &mut issues,
        m,
        "changeableDays",
        &[(
            |v| v == 0 || v >= 3,
            "At least 3 days, or 0 for governance mode",
        )],
        0,
    );
    if !issues.aborted() {
        issues.check(
            max_days == 0 || max_days >= min_days,
            "maxDays",
            "At least the minimum, or 0 for none",
        );
    }
    issues.finish()?;
    Ok(LockBody {
        name,
        remove,
        min_days,
        max_days,
        changeable_days,
    })
}

pub fn recovery_point_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let vault = vault(&mut issues, m, "vault");
    let arn = arn(&mut issues, m, "arn", "Enter a recovery point ARN");
    issues.finish()?;
    Ok((vault, arn))
}

pub fn plan_body(input: Option<&Value>) -> Result<PlanBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = text_or(&mut issues, m, "id", &[Rule::Max(128, TOO_BIG_128)], "");
    let name = plan_name(&mut issues, m, "name");
    let rule_name = text_or(
        &mut issues,
        m,
        "ruleName",
        &[Rule::Matches(&PLAN_NAME, NAME_MESSAGE)],
        "daily",
    );
    let vault = vault(&mut issues, m, "vault");
    let schedule = text_or(
        &mut issues,
        m,
        "schedule",
        &[Rule::Holds(
            |v| v.is_empty() || CRON.is_match(v),
            "A cron expression such as cron(0 5 * * ? *), or empty",
        )],
        "cron(0 5 * * ? *)",
    );
    let start_window_minutes = whole_or(
        &mut issues,
        m,
        "startWindowMinutes",
        &[
            (|v| v >= 60, "At least 60 minutes"),
            (|v| v <= 43_200, "At most 43,200 minutes"),
        ],
        Some(60),
    );
    let completion_window_minutes = whole_or(
        &mut issues,
        m,
        "completionWindowMinutes",
        &[
            (|v| v >= 120, "At least 120 minutes"),
            (
                |v| v <= 5_256_000,
                "Too big: expected number to be <=5256000",
            ),
        ],
        Some(10_080),
    );
    let cold_after_days = days(&mut issues, m, "coldAfterDays", &[], 0);
    let delete_after_days = days(&mut issues, m, "deleteAfterDays", &[], 0);
    if !issues.aborted() {
        issues.check(
            cold_after_days == 0
                || delete_after_days == 0
                || delete_after_days >= cold_after_days + 90,
            "deleteAfterDays",
            "At least 90 days after the move to cold storage",
        );
    }
    issues.finish()?;
    Ok(PlanBody {
        id,
        name,
        rule_name,
        vault,
        schedule,
        start_window_minutes,
        completion_window_minutes,
        cold_after_days,
        delete_after_days,
    })
}

pub fn plan_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = id(&mut issues, m, "id", "A plan ID");
    issues.finish()?;
    Ok(id)
}

pub fn selection_body(input: Option<&Value>) -> Result<SelectionBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let plan_id = id(&mut issues, m, "planId", "A plan ID");
    let name = plan_name(&mut issues, m, "name");
    let role_arn = role(&mut issues, m);
    let tag_key = text_or(
        &mut issues,
        m,
        "tagKey",
        &[Rule::Max(128, "At most 128 characters")],
        "",
    );
    let tag_value = text_or(
        &mut issues,
        m,
        "tagValue",
        &[Rule::Max(256, "At most 256 characters")],
        "",
    );
    let resources = list(
        &mut issues,
        m,
        "resources",
        Some(vec![]),
        &[Rule::Max(50, "At most 50 resources")],
        |issues, v| {
            text_of(
                issues,
                "resources",
                Some(v),
                true,
                &[Rule::Matches(&ARN, "Enter a resource ARN")],
            )
        },
    )
    .unwrap_or_default();
    if !issues.aborted() {
        issues.check(
            !tag_key.is_empty() || !resources.is_empty(),
            "tagKey",
            "Enter a tag, or pick resources",
        );
    }
    issues.finish()?;
    Ok(SelectionBody {
        plan_id,
        name,
        role_arn,
        tag_key,
        tag_value,
        resources,
    })
}

pub fn selection_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let too_small = "Too small: expected string to have >=1 characters";
    let plan_id = id(&mut issues, m, "planId", too_small);
    let id = id(&mut issues, m, "id", too_small);
    issues.finish()?;
    Ok((plan_id, id))
}

pub fn jobs_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let kind = enum_or(&mut issues, m, "kind", KINDS, "backup").unwrap_or_default();
    issues.finish()?;
    Ok(kind)
}

pub fn job_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let kind = enum_or(&mut issues, m, "kind", KINDS, "backup").unwrap_or_default();
    let id = id(&mut issues, m, "id", "A job ID");
    issues.finish()?;
    Ok((kind, id))
}

pub fn backup_job_body(input: Option<&Value>) -> Result<BackupJobBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let vault = vault(&mut issues, m, "vault");
    let resource_arn = arn(&mut issues, m, "resourceArn", "Enter a resource ARN");
    let role_arn = role(&mut issues, m);
    issues.finish()?;
    Ok(BackupJobBody {
        vault,
        resource_arn,
        role_arn,
    })
}

pub fn restore_body(input: Option<&Value>) -> Result<RestoreBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let recovery_point_arn = arn(
        &mut issues,
        m,
        "recoveryPointArn",
        "Enter a recovery point ARN",
    );
    let role_arn = role(&mut issues, m);
    let table_name = text(
        &mut issues,
        m,
        "tableName",
        true,
        &[Rule::Matches(
            &TABLE_NAME,
            "3 to 255 letters, numbers, periods, dashes and underscores",
        )],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(RestoreBody {
        recovery_point_arn,
        role_arn,
        table_name,
    })
}

pub fn copy_body(input: Option<&Value>) -> Result<CopyBody, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let recovery_point_arn = arn(
        &mut issues,
        m,
        "recoveryPointArn",
        "Enter a recovery point ARN",
    );
    let source_vault = vault(&mut issues, m, "sourceVault");
    let target_vault = vault(&mut issues, m, "targetVault");
    let role_arn = role(&mut issues, m);
    if !issues.aborted() {
        issues.check(
            source_vault != target_vault,
            "targetVault",
            "Pick another vault",
        );
    }
    issues.finish()?;
    Ok(CopyBody {
        recovery_point_arn,
        source_vault,
        target_vault,
        role_arn,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_as_zod() {
        assert_eq!(
            fields(
                lock_body(Some(
                    &json!({ "name": "v1", "minDays": 0, "maxDays": 5, "changeableDays": 1 })
                ))
                .unwrap_err()
            ),
            json!({
                "minDays": ["At least 1 day"],
                "changeableDays": ["At least 3 days, or 0 for governance mode"],
            })
        );
        assert_eq!(
            fields(
                lock_body(Some(&json!({ "name": "v1", "minDays": 10, "maxDays": 5 }))).unwrap_err()
            ),
            json!({ "maxDays": ["At least the minimum, or 0 for none"] })
        );
        assert_eq!(
            fields(plan_body(Some(&json!({ "name": "p", "vault": "v1", "schedule": "daily", "coldAfterDays": 10, "deleteAfterDays": 20 }))).unwrap_err()),
            json!({
                "schedule": ["A cron expression such as cron(0 5 * * ? *), or empty"],
                "deleteAfterDays": ["At least 90 days after the move to cold storage"],
            })
        );
        let p = plan_body(Some(&json!({ "name": "p", "vault": "v1" }))).unwrap();
        assert_eq!(
            (
                p.schedule.as_str(),
                p.rule_name.as_str(),
                p.start_window_minutes
            ),
            ("cron(0 5 * * ? *)", "daily", 60)
        );
        assert_eq!(
            fields(selection_body(Some(&json!({ "planId": "x", "name": "s", "roleArn": "arn:aws:iam::000000000000:role/r" }))).unwrap_err()),
            json!({ "tagKey": ["Enter a tag, or pick resources"] })
        );
        assert_eq!(
            fields(selection_body(Some(&json!({ "planId": "x", "name": "s", "roleArn": "arn:aws:iam::000000000000:role/r", "resources": ["bad"] }))).unwrap_err()),
            // A bad ARN doesn't abort the object, and the refine counts the list's length.
            json!({ "resources": ["Enter a resource ARN"] })
        );
        assert_eq!(
            fields(copy_body(Some(&json!({ "recoveryPointArn": "arn:aws:backup:us-east-1:000000000000:recovery-point:x", "sourceVault": "v1", "targetVault": "v1", "roleArn": "arn:aws:iam::000000000000:role/r" }))).unwrap_err()),
            json!({ "targetVault": ["Pick another vault"] })
        );
        assert_eq!(
            fields(jobs_query(&json!({ "kind": "nope" })).unwrap_err()),
            json!({ "kind": ["Invalid option: expected one of \"backup\"|\"restore\"|\"copy\""] })
        );
    }
}
