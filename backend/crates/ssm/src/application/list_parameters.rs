use super::SsmUseCases;
use crate::{
    domain::{Parameter, rules},
    error::SsmError,
    ports::out::Selection,
};

impl SsmUseCases {
    /// "/" lists every parameter, including those without a path. Sorted by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_parameters(
        &self,
        path: &str,
        recursive: bool,
    ) -> Result<Vec<Parameter>, SsmError> {
        rules::validate_path(path).map_err(|m| SsmError::field("path", m))?;
        let selection = if path == "/" && recursive {
            Selection::All
        } else {
            Selection::Path {
                path: path.to_owned(),
                recursive,
            }
        };
        let mut parameters = self.store.describe(selection).await?;
        parameters.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(parameters)
    }
}
