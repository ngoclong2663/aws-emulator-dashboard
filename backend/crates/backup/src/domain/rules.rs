//! The pure parts of `web/src/server/backup/*.ts` and `web/src/features/backup/lib/backup.ts`.

use std::sync::LazyLock;

use glue::domain::{js::slice_utf16, rules::iso};
use regex::Regex;
use serde_json::{Map, Value};
use shared::zod::length;

use super::{
    Check, JobRecord, JobSummary, PlanRecord, PointRecord, RecoveryPoint, Resource, Rule,
    Selection, Vault, VaultLock, VaultRecord, check,
};

/// The managed policies AWS Backup's role needs.
pub const BACKUP_POLICY: &str = "AWSBackupServiceRolePolicyForBackup";
pub const RESTORE_POLICY: &str = "AWSBackupServiceRolePolicyForRestores";
/// The resource types the emulator restores.
pub const RESTORABLE: [&str; 1] = ["DynamoDB"];

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static NAMED: LazyLock<Regex> =
    LazyLock::new(|| re(r":(?:table|file-system|volume|instance|db|cluster)/([^/]+)"));
static BUCKET: LazyLock<Regex> = LazyLock::new(|| re(r"^arn:aws[a-z-]*:s3:::([^/]+)"));
static TABLE_EXISTS: LazyLock<Regex> = LazyLock::new(|| re(r"Table already exists: [^\s:]+"));

pub fn restorable(kind: &str) -> bool {
    RESTORABLE.contains(&kind)
}

/// `nameOfArn`: the last part of an ARN, a table, bucket, volume or file system name.
pub fn name_of_arn(arn: &str) -> String {
    if let Some(c) = NAMED.captures(arn).or_else(|| BUCKET.captures(arn)) {
        return c[1].to_owned();
    }
    arn.rsplit([':', '/']).next().unwrap_or(arn).to_owned()
}

/// `typeOfArn`: "DynamoDB", "S3", "EBS", "EFS", "EC2", "RDS", … from a resource ARN.
pub fn type_of_arn(arn: &str) -> String {
    let service = arn.split(':').nth(2).unwrap_or_default();
    match service {
        "dynamodb" => "DynamoDB".into(),
        "s3" => "S3".into(),
        "elasticfilesystem" => "EFS".into(),
        "ec2" if arn.contains(":volume/") => "EBS".into(),
        "ec2" => "EC2".into(),
        "rds" => "RDS".into(),
        other => other.to_uppercase(),
    }
}

/// `shortMessage`: a job's message without the emulator's debug dump of the underlying error.
pub fn short_message(m: Option<&str>) -> Option<String> {
    let m = m.filter(|m| !m.is_empty())?;
    let head = m.split(" (ServiceError").next().unwrap_or_default();
    if let Some(found) = TABLE_EXISTS.find(head) {
        return Some(format!(
            "The restored table could not be created: {}",
            found.as_str()
        ));
    }
    Some(if length(head) > 400 {
        format!("{}…", slice_utf16(head, 400))
    } else {
        head.to_owned()
    })
}

/// `vaultOfArn`: the vault name in a vault ARN.
pub fn vault_of_arn(arn: Option<&str>) -> Option<String> {
    let arn = arn.filter(|a| !a.is_empty())?;
    arn.split(":backup-vault:").nth(1).map(str::to_owned)
}

/// `vaultOf`.
pub fn vault_of(v: &VaultRecord) -> Vault {
    let locked = v.locked.unwrap_or(false);
    Vault {
        name: v.name.clone().unwrap_or_default(),
        arn: v.arn.clone().unwrap_or_default(),
        created: iso(v.created_ms),
        recovery_points: v.recovery_points,
        encryption_key: v.encryption_key.clone(),
        locked,
        lock: (locked || v.min_days.is_some()).then(|| VaultLock {
            min_days: v.min_days,
            max_days: v.max_days,
            lock_date: iso(v.lock_date_ms),
        }),
    }
}

/// `pointOf`.
pub fn point_of(p: &PointRecord) -> RecoveryPoint {
    let resource_arn = p.resource_arn.clone().unwrap_or_default();
    let resource_type = p.resource_type.clone().unwrap_or_default();
    RecoveryPoint {
        arn: p.arn.clone().unwrap_or_default(),
        vault: p.vault.clone().unwrap_or_default(),
        resource_name: p
            .resource_name
            .clone()
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| name_of_arn(&resource_arn)),
        restorable: restorable(&resource_type),
        resource_arn,
        resource_type,
        status: p.status.clone().unwrap_or_default(),
        created: iso(p.created_ms),
        completed: iso(p.completed_ms),
        bytes: p.bytes.unwrap_or(0),
        cold_after_days: p.cold_days,
        delete_after_days: p.delete_days,
    }
}

/// `backupJobOf`, `restoreJobOf` or `copyJobOf`.
pub fn job_of(kind: &'static str, j: &JobRecord) -> JobSummary {
    let arn = j.resource_arn.as_deref().filter(|a| !a.is_empty());
    let (resource_type, resource_name, vault, target_vault) = match kind {
        "backup" => (
            j.resource_type.clone().or_else(|| arn.map(type_of_arn)),
            j.resource_name
                .clone()
                .filter(|n| !n.is_empty())
                .or_else(|| arn.map(name_of_arn)),
            j.vault_name
                .clone()
                .or_else(|| vault_of_arn(j.vault_arn.as_deref())),
            None,
        ),
        "restore" => (
            j.resource_type.clone(),
            arn.map(name_of_arn),
            vault_of_arn(j.vault_arn.as_deref()),
            None,
        ),
        _ => (
            j.resource_type.clone(),
            j.resource_name
                .clone()
                .filter(|n| !n.is_empty())
                .or_else(|| arn.map(name_of_arn)),
            vault_of_arn(j.vault_arn.as_deref()),
            vault_of_arn(j.target_vault_arn.as_deref()),
        ),
    };
    JobSummary {
        kind,
        id: j.id.clone().unwrap_or_default(),
        state: j.state.clone().unwrap_or_default(),
        message: short_message(j.message.as_deref()),
        resource_arn: j.resource_arn.clone(),
        resource_type,
        resource_name,
        vault,
        target_vault,
        recovery_point_arn: j.recovery_point_arn.clone(),
        role_arn: j.role_arn.clone(),
        created: iso(j.created_ms),
        completed: iso(j.completed_ms),
        bytes: j.bytes.unwrap_or(0),
        created_resource_arn: if kind == "restore" {
            j.created_resource_arn.clone()
        } else {
            None
        },
    }
}

/// `tagsOf`: a tag list as an object (the last of a repeated key wins).
pub fn tags_of(list: &[(String, String)]) -> Map<String, Value> {
    let mut out = Map::new();
    for (k, v) in list {
        out.insert(k.clone(), Value::String(v.clone()));
    }
    out
}

/// `resource(arn, type, name, tags)`.
pub fn resource(arn: String, kind: &str, name: String, tags: Map<String, Value>) -> Resource {
    Resource {
        arn,
        kind: kind.to_owned(),
        name,
        tags,
        restorable: restorable(kind),
    }
}

/// `matchesOf`: resources a selection picks now, listed by ARN ("*" for all), or carrying one
/// of its tags.
pub fn matches_of(
    resources: &[Resource],
    arns: &[String],
    tags: &[(String, String)],
) -> Vec<Resource> {
    resources
        .iter()
        .filter(|r| {
            arns.iter().any(|a| {
                a == "*" || *a == r.arn || a.strip_suffix('*').is_some_and(|p| r.arn.starts_with(p))
            }) || tags
                .iter()
                .any(|(k, v)| r.tag(k).is_some_and(|t| v.is_empty() || t == v))
        })
        .cloned()
        .collect()
}

/// `getPlan`'s rules.
pub fn rules_of(p: &PlanRecord) -> Vec<Rule> {
    p.rules
        .iter()
        .map(|r| Rule {
            name: r.name.clone(),
            vault: r.vault.clone(),
            schedule: r.schedule.clone().filter(|s| !s.is_empty()),
            start_window_minutes: r.start_window,
            completion_window_minutes: r.completion_window,
            cold_after_days: r.cold_days,
            delete_after_days: r.delete_days,
        })
        .collect()
}

/// `getPlan`'s checks: each rule's vault and schedule, and what each selection picks now.
pub fn plan_checks(rules: &[Rule], selections: &[Selection], vaults: &[String]) -> Vec<Check> {
    let mut checks = Vec::new();
    for r in rules {
        checks.push(if vaults.contains(&r.vault) {
            check(
                "Vault",
                "pass",
                format!("Rule {} keeps its recovery points in {}.", r.name, r.vault),
            )
        } else {
            check(
                "Vault",
                "fail",
                format!(
                    "Rule {} names vault {}, which doesn't exist: the emulator accepted the plan, but AWS would fail every backup. Create the vault.",
                    r.name, r.vault
                ),
            )
        });
        checks.push(match &r.schedule {
            Some(s) => check(
                "Schedule",
                "info",
                format!(
                    "{s} (UTC). The emulator never starts scheduled backups: choose Back up now on a resource to make a recovery point."
                ),
            ),
            None => check(
                "Schedule",
                "info",
                "No schedule: this rule backs up only on demand.",
            ),
        });
    }
    if selections.is_empty() {
        checks.push(check(
            "Resources",
            "fail",
            "No resources are assigned: the plan backs up nothing. Assign resources by tag or by ARN.",
        ));
    }
    for s in selections {
        checks.push(if s.matches.is_empty() {
            let what = if s.tags.is_empty() {
                "matches its ARNs".to_owned()
            } else {
                let tags: Vec<String> = s
                    .tags
                    .iter()
                    .map(|t| format!("{}={}", t.key, t.value))
                    .collect();
                format!("has the tag {}", tags.join(" or "))
            };
            check(
                "Resources",
                "fail",
                format!("{} picks no resource now: no resource {what}.", s.name),
            )
        } else {
            let names: Vec<&str> = s.matches.iter().map(|m| m.name.as_str()).collect();
            check(
                "Resources",
                "pass",
                format!(
                    "{} picks {} {} now: {}.",
                    s.name,
                    s.matches.len(),
                    if s.matches.len() == 1 {
                        "resource"
                    } else {
                        "resources"
                    },
                    names.join(", ")
                ),
            )
        });
    }
    checks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_arns_as_the_console() {
        assert_eq!(
            name_of_arn("arn:aws:dynamodb:us-east-1:000000000000:table/orders"),
            "orders"
        );
        assert_eq!(name_of_arn("arn:aws:s3:::lake"), "lake");
        assert_eq!(name_of_arn("arn:aws:sns:us-east-1:0:topic"), "topic");
        assert_eq!(type_of_arn("arn:aws:ec2:us-east-1:0:volume/vol-1"), "EBS");
        assert_eq!(type_of_arn("arn:aws:sqs:us-east-1:0:q"), "SQS");
        assert_eq!(
            short_message(Some(
                "the restored table could not be created: x Table already exists: p26-orders (ServiceError { .. })"
            )),
            Some(
                "The restored table could not be created: Table already exists: p26-orders".into()
            )
        );
        assert_eq!(short_message(Some("")), None);
        assert_eq!(
            vault_of_arn(Some("arn:aws:backup:us-east-1:0:backup-vault:tf26")),
            Some("tf26".into())
        );
        assert_eq!(vault_of_arn(Some("arn:x")), None);
        let r = resource(
            "arn:aws:dynamodb:us-east-1:0:table/a".into(),
            "DynamoDB",
            "a".into(),
            tags_of(&[("backup".into(), "daily".into())]),
        );
        assert_eq!(
            matches_of(
                std::slice::from_ref(&r),
                &[],
                &[("backup".into(), String::new())]
            )
            .len(),
            1
        );
        assert_eq!(
            matches_of(
                std::slice::from_ref(&r),
                &["arn:aws:dynamodb:*".into()],
                &[]
            )
            .len(),
            1
        );
        assert!(matches_of(&[r], &[], &[("backup".into(), "weekly".into())]).is_empty());
    }
}
