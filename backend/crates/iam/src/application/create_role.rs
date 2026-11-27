use super::IamUseCases;
use crate::{
    domain::rules::{validate_name, validate_policy_document},
    error::IamError,
};

impl IamUseCases {
    #[tracing::instrument(skip(self, trust_policy))]
    pub async fn create_role(
        &self,
        name: &str,
        trust_policy: &str,
        description: &str,
    ) -> Result<(), IamError> {
        validate_name(name, "role name", 64).map_err(|message| IamError::InvalidField {
            field: "name",
            message,
        })?;
        validate_policy_document(trust_policy).map_err(|message| IamError::InvalidField {
            field: "trustPolicy",
            message,
        })?;
        let description = Some(description.trim()).filter(|d| !d.is_empty());
        self.store
            .create_role(name, trust_policy.trim(), description)
            .await
    }
}
