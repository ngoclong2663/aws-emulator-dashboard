use super::RdsUseCases;
use crate::{
    domain::{Restore, checks},
    error::RdsError,
};

impl RdsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_snapshot(&self, database: &str, id: &str) -> Result<(), RdsError> {
        checks::database_name(database, "databaseId")?;
        checks::snapshot_name(id, "id")?;
        // The emulator takes one of a cluster's instance. AWS refuses.
        let db = self.store.instance(database).await?;
        if db.instance.cluster_id.is_some() {
            return Err(RdsError::field(
                "databaseId",
                "A cluster's instances have no snapshots of their own",
            ));
        }
        self.store.create_snapshot(database, id).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_snapshot(&self, id: &str) -> Result<(), RdsError> {
        checks::snapshot_ref(id, "id")?;
        // The emulator deletes automated ones too. AWS refuses.
        if self.store.snapshot(id).await?.snapshot_type != "manual" {
            return Err(RdsError::InvalidState(
                "Automated snapshots are deleted with their database",
            ));
        }
        self.store.delete_snapshot(id).await
    }

    /// Into a new database, with a managed password of its own: the source's doesn't work there
    /// (measured).
    #[tracing::instrument(skip(self))]
    pub async fn restore_snapshot(&self, mut restore: Restore) -> Result<String, RdsError> {
        checks::restore(&restore)?;
        let snapshot = self.store.snapshot(&restore.snapshot_id).await?;
        if snapshot.status != "available" {
            return Err(RdsError::InvalidState("The snapshot isn't ready yet"));
        }
        restore.security_group_ids = self
            .groups_for(&restore.subnet_group, restore.security_group_ids)
            .await?;
        self.store.restore(&restore).await?;
        Ok(restore.id)
    }
}
