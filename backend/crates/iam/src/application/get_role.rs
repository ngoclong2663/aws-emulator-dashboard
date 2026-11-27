use super::IamUseCases;
use crate::{domain::RoleDetails, error::IamError};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_role(&self, name: &str) -> Result<RoleDetails, IamError> {
        let role = self.store.get_role(name).await?;
        let (attached, inline) =
            tokio::try_join!(self.store.role_attached(name), self.store.role_inline(name))?;
        Ok(RoleDetails {
            role,
            attached,
            inline,
        })
    }
}
