use futures_util::future::try_join_all;

use super::IamUseCases;
use crate::{domain::rules::is_service_linked, error::IamError};

impl IamUseCases {
    /// Detaches policies, deletes inline policies and leaves instance profiles first (DeleteRole refuses otherwise).
    #[tracing::instrument(skip(self))]
    pub async fn delete_role(&self, name: &str) -> Result<(), IamError> {
        let role = self.get_role(name).await?;
        if is_service_linked(&role.role.path) {
            return Err(IamError::Protected(
                "Service-linked roles are managed by their AWS service",
            ));
        }
        let s = &self.store;
        let profiles = s.role_instance_profiles(name).await.unwrap_or_default();
        try_join_all(
            role.attached
                .iter()
                .map(|p| s.detach_role_policy(name, &p.arn)),
        )
        .await?;
        try_join_all(
            role.inline
                .iter()
                .map(|p| s.delete_role_inline(name, &p.name)),
        )
        .await?;
        try_join_all(profiles.iter().map(|p| s.remove_role_from_profile(name, p))).await?;
        s.delete_role(name).await
    }
}
