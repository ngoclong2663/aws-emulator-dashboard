use super::IamUseCases;
use crate::error::IamError;

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_access_key(&self, name: &str, key_id: &str) -> Result<(), IamError> {
        self.store.delete_access_key(name, key_id).await
    }
}
