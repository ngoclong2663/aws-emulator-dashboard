use super::IamUseCases;
use crate::{
    domain::{EMULATOR_USER, NewAccessKey},
    error::IamError,
};

impl IamUseCases {
    /// The secret is returned once and never logged.
    #[tracing::instrument(skip(self))]
    pub async fn create_access_key(&self, name: &str) -> Result<NewAccessKey, IamError> {
        if name == EMULATOR_USER {
            return Err(IamError::Protected(
                "The emulator user's keys are managed by the emulator itself",
            ));
        }
        self.store.create_access_key(name).await
    }
}
