use super::IamUseCases;
use crate::{
    domain::rules::{validate_name, validate_path},
    error::IamError,
};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_user(&self, name: &str, path: &str) -> Result<(), IamError> {
        validate_name(name, "user name", 64).map_err(|message| IamError::InvalidField {
            field: "name",
            message,
        })?;
        validate_path(path).map_err(|message| IamError::InvalidField {
            field: "path",
            message,
        })?;
        self.store.create_user(name, path).await
    }
}
