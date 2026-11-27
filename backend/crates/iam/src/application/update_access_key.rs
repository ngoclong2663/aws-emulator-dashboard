use super::IamUseCases;
use crate::error::IamError;

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn update_access_key(
        &self,
        name: &str,
        key_id: &str,
        active: bool,
    ) -> Result<(), IamError> {
        self.store.update_access_key(name, key_id, active).await
    }
}
