use futures_util::future::try_join_all;

use super::IamUseCases;
use crate::{domain::EMULATOR_USER, error::IamError};

impl IamUseCases {
    /// IAM refuses DeleteUser while anything is attached, so this removes group memberships,
    /// policies, access keys and the login profile first, like the AWS console.
    #[tracing::instrument(skip(self))]
    pub async fn delete_user(&self, name: &str) -> Result<(), IamError> {
        if name == EMULATOR_USER {
            return Err(IamError::Protected(
                "The emulator user is the console's own identity and can't be deleted",
            ));
        }
        let user = self.get_user(name).await?;
        let s = &self.store;
        try_join_all(
            user.groups
                .iter()
                .map(|g| s.remove_user_from_group(name, g)),
        )
        .await?;
        try_join_all(
            user.attached
                .iter()
                .map(|p| s.detach_user_policy(name, &p.arn)),
        )
        .await?;
        try_join_all(
            user.inline
                .iter()
                .map(|p| s.delete_user_inline(name, &p.name)),
        )
        .await?;
        try_join_all(
            user.access_keys
                .iter()
                .map(|k| s.delete_access_key(name, &k.id)),
        )
        .await?;
        // Users without a console password have no login profile: ignore that error.
        let _ = s.delete_login_profile(name).await;
        s.delete_user(name).await
    }
}
