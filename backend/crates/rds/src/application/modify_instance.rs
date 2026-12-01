use super::{RdsUseCases, check_id};
use crate::{
    domain::{Changes, checks},
    error::RdsError,
};

impl RdsUseCases {
    /// What AWS would refuse and the emulator doesn't is refused here.
    #[tracing::instrument(skip(self))]
    pub async fn modify_instance(&self, id: &str, changes: &Changes) -> Result<(), RdsError> {
        check_id(id)?;
        checks::changes(changes)?;
        let nothing = changes.instance_class.is_none()
            && changes.storage.is_none()
            && changes.deletion_protection.is_none();
        if nothing {
            return Err(RdsError::InvalidForm("Nothing to change"));
        }
        let db = self.store.instance(id).await?.instance;
        if db.status != "available" {
            return Err(RdsError::InvalidState(
                "Only an available database can be changed",
            ));
        }
        let member = db.cluster_id.is_some();
        if member && changes.storage.is_some() {
            return Err(RdsError::field(
                "storage",
                "The cluster manages its instances' storage",
            ));
        }
        if member && changes.deletion_protection.is_some() {
            return Err(RdsError::field(
                "deletionProtection",
                "Deletion protection belongs to the cluster",
            ));
        }
        if let Some(storage) = changes.storage {
            checks::growth(db.storage, storage)?;
        }
        self.store.modify_instance(id, changes).await
    }
}
