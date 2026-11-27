use super::IamUseCases;
use crate::error::IamError;

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn detach_user_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.store.detach_user_policy(name, arn).await
    }
}
