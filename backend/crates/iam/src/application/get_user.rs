use super::IamUseCases;
use crate::{domain::UserDetails, error::IamError};

impl IamUseCases {
    /// The user with groups, managed and inline policies, and access keys.
    #[tracing::instrument(skip(self))]
    pub async fn get_user(&self, name: &str) -> Result<UserDetails, IamError> {
        let user = self.store.get_user(name).await?;
        let (groups, attached, inline, access_keys) = tokio::try_join!(
            self.store.user_groups(name),
            self.store.user_attached(name),
            self.store.user_inline(name),
            self.store.access_keys(name)
        )?;
        Ok(UserDetails {
            user,
            groups,
            attached,
            inline,
            access_keys,
        })
    }
}
