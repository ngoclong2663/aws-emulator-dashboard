use super::S3UseCases;
use crate::{domain::rules::validate_bucket_name, error::S3Error};

impl S3UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_bucket(&self, name: &str) -> Result<(), S3Error> {
        validate_bucket_name(name).map_err(|m| S3Error::InvalidField {
            field: "name",
            message: m.into(),
        })?;
        self.store.create_bucket(name).await
    }
}
