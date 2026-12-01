use super::{RdsUseCases, check_id};
use crate::{domain::checks, error::RdsError};

impl RdsUseCases {
    /// Its managed password and automated backups go with it. Replicas become databases of their
    /// own. Takes a final snapshot or skips it, never neither: nobody should lose data by leaving
    /// something out.
    #[tracing::instrument(skip(self))]
    pub async fn delete_instance(
        &self,
        id: &str,
        final_snapshot: Option<&str>,
        skip: bool,
    ) -> Result<(), RdsError> {
        check_id(id)?;
        if let Some(name) = final_snapshot {
            checks::snapshot_name(name, "finalSnapshot")?;
        }
        if final_snapshot.is_some() == skip {
            return Err(RdsError::field(
                "finalSnapshot",
                "Name a final snapshot, or skip it",
            ));
        }
        let db = self.store.instance(id).await?;
        if db.deletion_protection {
            return Err(RdsError::Protected);
        }
        let part = db.instance.cluster_id.is_some() || db.replica_of.is_some();
        if part && final_snapshot.is_some() {
            return Err(RdsError::field(
                "finalSnapshot",
                "A replica or a cluster's instance is deleted without a final snapshot",
            ));
        }
        let name = final_snapshot.unwrap_or_default();
        self.store.delete_instance(id, name).await
    }
}
