use futures_util::future::try_join_all;

use super::IamUseCases;
use crate::{domain::rules::is_aws_managed, error::IamError};

impl IamUseCases {
    /// Detaches the policy everywhere and deletes its old versions first (DeletePolicy refuses otherwise).
    #[tracing::instrument(skip(self))]
    pub async fn delete_policy(&self, arn: &str) -> Result<(), IamError> {
        if is_aws_managed(arn) {
            return Err(IamError::Protected("AWS managed policies can't be deleted"));
        }
        let s = &self.store;
        let entities = s.policy_entities(arn).await?;
        try_join_all(entities.users.iter().map(|u| s.detach_user_policy(u, arn))).await?;
        try_join_all(entities.roles.iter().map(|r| s.detach_role_policy(r, arn))).await?;
        try_join_all(
            entities
                .groups
                .iter()
                .map(|g| s.detach_group_policy(g, arn)),
        )
        .await?;
        let versions = s.policy_versions(arn).await?;
        try_join_all(
            versions
                .iter()
                .filter(|v| !v.is_default)
                .map(|v| s.delete_policy_version(arn, &v.id)),
        )
        .await?;
        s.delete_policy(arn).await
    }
}
