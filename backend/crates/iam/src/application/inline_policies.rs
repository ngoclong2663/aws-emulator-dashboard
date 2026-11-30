use super::IamUseCases;
use crate::{
    domain::{
        EMULATOR_USER, IdentityKind,
        rules::{validate_name, validate_policy_document},
    },
    error::IamError,
};

/// Users, roles and groups take inline policies the same way.
impl IamUseCases {
    /// Creates the inline policy, or replaces the one with this name.
    #[tracing::instrument(skip(self, document))]
    pub async fn put_inline(
        &self,
        kind: IdentityKind,
        name: &str,
        policy: &str,
        document: &str,
    ) -> Result<(), IamError> {
        let field = |field: &'static str| move |message| IamError::InvalidField { field, message };
        validate_name(policy, "policy name", 128).map_err(field("name"))?;
        validate_policy_document(document).map_err(field("document"))?;
        check_editable(kind, name)?;
        self.store.put_inline(kind, name, policy, document).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_inline(
        &self,
        kind: IdentityKind,
        name: &str,
        policy: &str,
    ) -> Result<(), IamError> {
        check_editable(kind, name)?;
        match kind {
            IdentityKind::User => self.store.delete_user_inline(name, policy).await,
            IdentityKind::Role => self.store.delete_role_inline(name, policy).await,
            IdentityKind::Group => self.store.delete_group_inline(name, policy).await,
        }
    }
}

fn check_editable(kind: IdentityKind, name: &str) -> Result<(), IamError> {
    if kind == IdentityKind::User && name == EMULATOR_USER {
        return Err(IamError::Protected(
            "The emulator user is the console's own identity and can't be edited",
        ));
    }
    Ok(())
}
