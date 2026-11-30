use futures_util::future::try_join_all;

use super::IamUseCases;
use crate::{
    domain::{
        PolicyVersion,
        rules::{is_aws_managed, is_version_id, validate_policy_document, version_number},
    },
    error::IamError,
};

impl IamUseCases {
    /// Newest first, with documents. A policy has at most 5 versions.
    #[tracing::instrument(skip(self))]
    pub async fn list_versions(&self, arn: &str) -> Result<Vec<(PolicyVersion, String)>, IamError> {
        let mut versions = self.store.policy_versions(arn).await?;
        versions.sort_by_key(|v| std::cmp::Reverse(version_number(&v.id)));
        let documents = try_join_all(
            versions
                .iter()
                .map(|v| self.store.policy_document(arn, &v.id)),
        )
        .await?;
        Ok(versions.into_iter().zip(documents).collect())
    }

    /// Saving a policy is a new version, which becomes the default.
    #[tracing::instrument(skip(self, document))]
    pub async fn create_version(&self, arn: &str, document: &str) -> Result<String, IamError> {
        validate_policy_document(document).map_err(|message| IamError::InvalidField {
            field: "document",
            message,
        })?;
        check_customer(arn)?;
        self.store.create_policy_version(arn, document).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_default_version(&self, arn: &str, version: &str) -> Result<(), IamError> {
        check_version(version)?;
        check_customer(arn)?;
        self.store.set_default_version(arn, version).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_version(&self, arn: &str, version: &str) -> Result<(), IamError> {
        check_version(version)?;
        check_customer(arn)?;
        self.store.delete_policy_version(arn, version).await
    }
}

fn check_customer(arn: &str) -> Result<(), IamError> {
    if is_aws_managed(arn) {
        return Err(IamError::Protected("AWS managed policies can't be edited"));
    }
    Ok(())
}

fn check_version(id: &str) -> Result<(), IamError> {
    if is_version_id(id) {
        return Ok(());
    }
    Err(IamError::InvalidField {
        field: "versionId",
        message: "Not a policy version".into(),
    })
}
