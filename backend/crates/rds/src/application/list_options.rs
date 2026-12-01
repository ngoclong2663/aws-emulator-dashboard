use super::{RdsUseCases, check};
use crate::{
    domain::{Options, rules},
    error::RdsError,
};

impl RdsUseCases {
    /// Without a version: the engine's default one.
    #[tracing::instrument(skip(self))]
    pub async fn list_options(
        &self,
        engine: &str,
        wanted: Option<&str>,
    ) -> Result<Options, RdsError> {
        check(rules::is_engine(engine), "engine", "Not an engine")?;
        if let Some(version) = wanted {
            check(rules::is_version(version), "version", "Not a version")?;
        }
        let (mut versions, default_version) = tokio::try_join!(
            self.store.versions(engine),
            self.store.default_version(engine)
        )?;
        versions.reverse();
        let version = wanted.unwrap_or(&default_version).to_owned();
        let mut classes = if version.is_empty() {
            vec![]
        } else {
            self.store.classes(engine, &version).await?
        };
        classes.sort();
        classes.dedup();
        Ok(Options {
            versions,
            default_version,
            version,
            classes,
        })
    }
}
