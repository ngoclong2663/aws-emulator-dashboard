use super::SsmUseCases;
use crate::{
    domain::{Export, ExportFormat, rules},
    error::SsmError,
};

impl SsmUseCases {
    /// Decrypted values under a path, as `.env` lines or JSON.
    #[tracing::instrument(skip(self))]
    pub async fn export_parameters(
        &self,
        path: &str,
        format: ExportFormat,
    ) -> Result<Export, SsmError> {
        rules::validate_path(path).map_err(|m| SsmError::field("path", m))?;
        let mut entries = self.store.values_by_path(path).await?;
        entries.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(rules::to_export(&entries, path, format))
    }
}
