//! `web/src/server/backup/vaults.ts`: vaults, their recovery points and Vault Lock.

use stepfunctions::domain::{collate::locale_cmp, json::parse};

use super::{BackupUseCases, R};
use crate::{
    domain::{
        LockBody, RecoveryPoint, Vault, VaultDetail,
        rules::{point_of, vault_of},
    },
    error::backup,
};

impl BackupUseCases {
    /// `listVaults`: by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_vaults(&self) -> R<Vec<Vault>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.backup.vaults(token).await.map_err(backup)?;
            out.extend(page.iter().map(vault_of));
            token = next;
            if token.is_none() {
                break;
            }
        }
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// `pointsOf`: a vault's recovery points, newest first.
    pub async fn points_of(&self, vault: &str) -> R<Vec<RecoveryPoint>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.backup.points(vault, token).await.map_err(backup)?;
            out.extend(page.iter().map(point_of));
            token = next;
            if token.is_none() {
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

    /// `getVault`: with its recovery points and access policy (indented).
    #[tracing::instrument(skip(self))]
    pub async fn get_vault(&self, name: &str) -> R<VaultDetail> {
        let v = self.backup.vault(name).await.map_err(backup)?;
        let points = self.points_of(name).await?;
        // A vault with no policy answers ResourceNotFound.
        let policy = self.backup.vault_policy(name).await.ok().flatten();
        let policy = policy.filter(|p| !p.is_empty()).map(|p| {
            parse(&p)
                .ok()
                .and_then(|v| serde_json::to_string_pretty(&v).ok())
                .unwrap_or(p)
        });
        Ok(VaultDetail {
            vault: vault_of(&v),
            points,
            policy,
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn put_vault(&self, name: &str) -> R<String> {
        self.backup.create_vault(name).await.map_err(backup)?;
        Ok(name.to_owned())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_vault(&self, name: &str) -> R<()> {
        self.backup.delete_vault(name).await.map_err(backup)
    }

    /// `lockVault`: sets Vault Lock, or removes it while it is in governance mode.
    #[tracing::instrument(skip(self))]
    pub async fn lock_vault(&self, b: &LockBody) -> R<String> {
        if b.remove {
            self.backup.delete_lock(&b.name).await.map_err(backup)?;
        } else {
            self.backup
                .put_lock(
                    &b.name,
                    b.min_days,
                    (b.max_days != 0).then_some(b.max_days),
                    (b.changeable_days != 0).then_some(b.changeable_days),
                )
                .await
                .map_err(backup)?;
        }
        Ok(b.name.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_recovery_point(&self, vault: &str, arn: &str) -> R<()> {
        self.backup.delete_point(vault, arn).await.map_err(backup)
    }
}
