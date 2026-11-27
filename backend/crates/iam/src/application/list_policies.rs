use super::IamUseCases;
use crate::{
    domain::{Policy, PolicyScope},
    error::IamError,
};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_policies(&self, scope: PolicyScope) -> Result<Vec<Policy>, IamError> {
        let mut policies = self.store.list_policies(scope).await?;
        policies.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(policies)
    }
}
