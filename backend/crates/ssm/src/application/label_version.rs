use super::SsmUseCases;
use crate::{domain::rules, error::SsmError};

impl SsmUseCases {
    /// A label points at one version: adding it to another version moves it.
    #[tracing::instrument(skip(self))]
    pub async fn label_version(
        &self,
        name: &str,
        version: i64,
        labels: &[String],
    ) -> Result<Vec<String>, SsmError> {
        for label in labels {
            rules::validate_label(label).map_err(|m| SsmError::field("labels", m))?;
        }
        self.store.label(name, version, labels).await
    }
}
