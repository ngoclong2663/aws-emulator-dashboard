use super::EventsUseCases;
use crate::{domain::Archive, error::EventsError};

impl EventsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_archives(&self) -> Result<Vec<Archive>, EventsError> {
        let mut found = self.store.archives().await?;
        found.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(found)
    }
}
