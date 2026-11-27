use super::IamUseCases;
use crate::{
    domain::rules::{validate_name, validate_policy_document},
    error::IamError,
};

impl IamUseCases {
    /// Returns the new policy's ARN.
    #[tracing::instrument(skip(self, document))]
    pub async fn create_policy(
        &self,
        name: &str,
        document: &str,
        description: &str,
    ) -> Result<String, IamError> {
        validate_name(name, "policy name", 128).map_err(|message| IamError::InvalidField {
            field: "name",
            message,
        })?;
        validate_policy_document(document).map_err(|message| IamError::InvalidField {
            field: "document",
            message,
        })?;
        let description = Some(description.trim()).filter(|d| !d.is_empty());
        self.store
            .create_policy(name, document.trim(), description)
            .await
    }
}
