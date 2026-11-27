use super::IamUseCases;
use crate::{domain::PolicyDetails, error::IamError};

impl IamUseCases {
    /// The policy, its default version's document, and where it is attached.
    #[tracing::instrument(skip(self))]
    pub async fn get_policy(&self, arn: &str) -> Result<PolicyDetails, IamError> {
        let policy = self.store.get_policy(arn).await?;
        let version = policy
            .default_version_id
            .clone()
            .unwrap_or_else(|| "v1".into());
        let (document, entities) = tokio::try_join!(
            self.store.policy_document(arn, &version),
            self.store.policy_entities(arn)
        )?;
        Ok(PolicyDetails {
            policy,
            document,
            entities,
        })
    }
}
