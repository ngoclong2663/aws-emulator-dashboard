use super::SecretsUseCases;
use crate::{
    domain::{SecretUpdate, rules},
    error::SecretsError,
};

impl SecretsUseCases {
    /// Fields left out keep their value; `tags` replaces the whole set.
    #[tracing::instrument(skip(self, update))]
    pub async fn update_secret(&self, id: &str, update: SecretUpdate) -> Result<(), SecretsError> {
        if let Some(tags) = &update.tags {
            rules::validate_tags(tags).map_err(|m| SecretsError::field("tags", m))?;
        }
        let current = self.store.describe(id).await?;
        if let Some(description) = &update.description {
            self.store.set_description(id, description).await?;
        }
        if let Some(tags) = &update.tags {
            let removed = rules::removed_tag_keys(&current.tags, tags);
            if !removed.is_empty() {
                self.store.untag(id, &removed).await?;
            }
            if !tags.is_empty() {
                self.store.tag(id, tags).await?;
            }
        }
        Ok(())
    }
}
