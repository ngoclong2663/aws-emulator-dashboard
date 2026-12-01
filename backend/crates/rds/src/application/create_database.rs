use super::RdsUseCases;
use crate::{
    domain::{NewInstance, checks},
    error::RdsError,
};

impl RdsUseCases {
    /// The password is made and kept by Secrets Manager: none passes through here.
    #[tracing::instrument(skip(self))]
    pub async fn create_database(&self, mut new: NewInstance) -> Result<String, RdsError> {
        checks::instance(&new)?;
        new.security_group_ids = self
            .groups_for(&new.subnet_group, new.security_group_ids)
            .await?;
        self.store.create_instance(&new).await?;
        Ok(new.id)
    }
}
