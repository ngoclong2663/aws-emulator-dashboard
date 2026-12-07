use futures::future::try_join_all;

use super::KmsUseCases;
use crate::{
    domain::{Key, rules},
    error::KmsError,
};

impl KmsUseCases {
    /// Customer and AWS managed keys, by first alias (keys without one last), then ID.
    #[tracing::instrument(skip(self))]
    pub async fn list_keys(&self) -> Result<Vec<Key>, KmsError> {
        let (ids, aliases) = tokio::try_join!(self.store.key_ids(), self.store.aliases(None))?;
        let aliases = &aliases;
        let found = ids
            .into_iter()
            .filter(|id| !id.is_empty())
            .map(|id| async move {
                let m = self.store.describe(&id).await?.unwrap_or_default();
                let rotation = if rules::rotation_applies(&m) {
                    self.store
                        .rotation_status(&m.key_id)
                        .await
                        .map(|r| r.enabled)
                } else {
                    None
                };
                let named = aliases
                    .iter()
                    .filter(|a| a.target_key_id.as_deref() == Some(id.as_str()))
                    .map(|a| a.name.clone())
                    .collect();
                Ok::<_, KmsError>(rules::key_of(&m, named, rotation))
            });
        let mut keys = try_join_all(found).await?;
        rules::sort_keys(&mut keys);
        Ok(keys)
    }
}
