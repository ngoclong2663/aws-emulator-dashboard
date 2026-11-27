use super::IamUseCases;
use crate::error::IamError;

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn detach_role_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.store.detach_role_policy(name, arn).await
    }
}
