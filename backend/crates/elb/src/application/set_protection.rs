use super::{ElbUseCases, check_load_balancer};
use crate::error::ElbError;

impl ElbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn set_protection(&self, arn: &str, enabled: bool) -> Result<(), ElbError> {
        check_load_balancer(arn)?;
        self.store.load_balancer(arn).await?;
        self.store.set_protection(arn, enabled).await
    }
}
