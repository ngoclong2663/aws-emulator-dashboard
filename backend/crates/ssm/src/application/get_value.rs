use super::SsmUseCases;
use crate::{domain::ParameterValue, error::SsmError};

impl SsmUseCases {
    /// `selector` is a version number, a label, or empty for the latest version.
    #[tracing::instrument(skip(self))]
    pub async fn get_value(
        &self,
        name: &str,
        selector: &str,
        decrypt: bool,
    ) -> Result<ParameterValue, SsmError> {
        if selector.is_empty() {
            self.store.value(name, decrypt).await
        } else {
            self.store
                .value(&format!("{name}:{selector}"), decrypt)
                .await
        }
    }
}
