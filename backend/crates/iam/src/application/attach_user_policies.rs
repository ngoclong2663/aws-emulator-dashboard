use super::IamUseCases;
use crate::error::IamError;

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn attach_user_policies(&self, name: &str, arns: &[String]) -> Result<(), IamError> {
        for arn in arns {
            self.store.attach_user_policy(name, arn).await?;
        }
        Ok(())
    }
}
