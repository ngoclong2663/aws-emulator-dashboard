use super::IamUseCases;
use crate::{domain::User, error::IamError};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_users(&self) -> Result<Vec<User>, IamError> {
        let mut users = self.store.list_users().await?;
        users.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(users)
    }
}
