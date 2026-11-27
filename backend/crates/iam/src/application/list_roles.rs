use super::IamUseCases;
use crate::{domain::Role, error::IamError};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_roles(&self) -> Result<Vec<Role>, IamError> {
        let mut roles = self.store.list_roles().await?;
        roles.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(roles)
    }
}
