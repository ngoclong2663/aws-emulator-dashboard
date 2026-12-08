//! `web/src/server/backup/jobs.ts`: backup, restore and copy jobs, listed, explained and started.

use percent_encoding::percent_decode_str;
use stepfunctions::domain::collate::locale_cmp;

use super::{BackupUseCases, R};
use crate::{
    domain::{
        BackupJobBody, CopyBody, Job, JobSummary, RestoreBody, StartedJob,
        explain::{RoleFacts, explain_backup, explain_copy, explain_restore, role_checks},
        rules::{BACKUP_POLICY, RESTORE_POLICY, job_of},
    },
    error::{backup, no_recovery_point},
};

/// The kinds of job, as the API names them.
pub fn kind_of(kind: &str) -> &'static str {
    match kind {
        "restore" => "restore",
        "copy" => "copy",
        _ => "backup",
    }
}

impl BackupUseCases {
    /// `listJobs`: newest first (up to about 1,000).
    #[tracing::instrument(skip(self))]
    pub async fn list_jobs(&self, kind: &str) -> R<Vec<JobSummary>> {
        let kind = kind_of(kind);
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.backup.jobs(kind, token).await.map_err(backup)?;
            out.extend(page.iter().map(|j| job_of(kind, j)));
            token = next;
            if token.is_none() || out.len() >= 1000 {
                break;
            }
        }
        out.sort_by(|a, b| {
            locale_cmp(
                b.created.as_deref().unwrap_or_default(),
                a.created.as_deref().unwrap_or_default(),
            )
        });
        Ok(out)
    }

    /// What IAM says about a job's role (`roleChecks`' reads).
    async fn role_facts(&self, role_arn: Option<&str>) -> Option<RoleFacts> {
        let arn = role_arn.filter(|a| !a.is_empty())?;
        let name = arn.rsplit('/').next().unwrap_or_default().to_owned();
        let Some(raw) = self.roles.trust(&name).await else {
            return Some(RoleFacts {
                name,
                trust: None,
                attached: vec![],
            });
        };
        let trust = percent_decode_str(&raw).decode_utf8_lossy().into_owned();
        let attached = self.roles.attached(&name).await;
        Some(RoleFacts {
            name,
            trust: Some(trust),
            attached,
        })
    }

    /// `getJob`: the job, what its role has, and why it ended as it did.
    #[tracing::instrument(skip(self))]
    pub async fn get_job(&self, kind: &str, id: &str) -> R<Job> {
        let kind = kind_of(kind);
        let record = self.backup.job(kind, id).await.map_err(backup)?;
        let j = job_of(kind, &record);
        let facts = self.role_facts(j.role_arn.as_deref()).await;
        let (verdict, checks) = match kind {
            "backup" => explain_backup(&j, role_checks(facts, BACKUP_POLICY, true)),
            "restore" => explain_restore(&j, role_checks(facts, RESTORE_POLICY, false)),
            _ => explain_copy(&j, role_checks(facts, BACKUP_POLICY, true)),
        };
        Ok(Job {
            summary: j,
            verdict,
            checks,
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn start_backup(&self, b: &BackupJobBody) -> R<StartedJob> {
        let id = self
            .backup
            .start_backup(&b.vault, &b.resource_arn, &b.role_arn)
            .await
            .map_err(backup)?;
        Ok(StartedJob {
            id: id.unwrap_or_default(),
            kind: "backup",
        })
    }

    /// `vaultOfPoint`: the vault that holds a recovery point.
    async fn vault_of_point(&self, arn: &str) -> R<Option<String>> {
        for v in self.list_vaults().await? {
            if v.recovery_points == 0 {
                continue;
            }
            if self.points_of(&v.name).await?.iter().any(|p| p.arn == arn) {
                return Ok(Some(v.name));
            }
        }
        Ok(None)
    }

    /// `startRestore`: a DynamoDB recovery point to a new table, with the metadata the backup
    /// recorded.
    #[tracing::instrument(skip(self))]
    pub async fn start_restore(&self, b: &RestoreBody) -> R<StartedJob> {
        let Some(vault) = self.vault_of_point(&b.recovery_point_arn).await? else {
            return Err(no_recovery_point());
        };
        let (resource_type, mut metadata) = self
            .backup
            .restore_metadata(&vault, &b.recovery_point_arn)
            .await
            .map_err(backup)?;
        metadata.retain(|(k, _)| k != "targetTableName");
        metadata.push(("targetTableName".to_owned(), b.table_name.clone()));
        let id = self
            .backup
            .start_restore(
                &b.recovery_point_arn,
                &b.role_arn,
                resource_type.as_deref(),
                metadata,
            )
            .await
            .map_err(backup)?;
        Ok(StartedJob {
            id: id.unwrap_or_default(),
            kind: "restore",
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn start_copy(&self, b: &CopyBody) -> R<StartedJob> {
        let region = if self.region.is_empty() {
            "us-east-1"
        } else {
            &self.region
        };
        let account = self.account.account().await?;
        let target = format!(
            "arn:aws:backup:{region}:{account}:backup-vault:{}",
            b.target_vault
        );
        let id = self
            .backup
            .start_copy(&b.recovery_point_arn, &b.source_vault, &target, &b.role_arn)
            .await
            .map_err(backup)?;
        Ok(StartedJob {
            id: id.unwrap_or_default(),
            kind: "copy",
        })
    }
}
