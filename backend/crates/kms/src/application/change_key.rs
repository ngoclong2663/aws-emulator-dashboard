use super::KmsUseCases;
use crate::{
    domain::{Deletion, KeyId},
    error::KmsError,
};

type R<T> = Result<T, KmsError>;

impl KmsUseCases {
    /// Only customer managed keys change here: AWS manages its own. KMS wants the key ID, not an
    /// alias.
    async fn customer(&self, id: &str) -> R<String> {
        let m = self.describe(id).await?;
        if m.manager == "AWS" {
            return Err(KmsError::AwsManaged);
        }
        Ok(m.key_id)
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_key_state(&self, id: &str, enabled: bool) -> R<KeyId> {
        let work = async {
            let id = self.customer(id).await?;
            self.store.set_enabled(&id, enabled).await?;
            Ok(KeyId { id })
        };
        work.await.map_err(KmsError::worded)
    }

    #[tracing::instrument(skip(self))]
    pub async fn set_rotation(
        &self,
        id: &str,
        enabled: bool,
        period_days: Option<i64>,
    ) -> R<KeyId> {
        let work = async {
            let id = self.customer(id).await?;
            self.store.set_rotation(&id, enabled, period_days).await?;
            Ok(KeyId { id })
        };
        work.await.map_err(KmsError::worded)
    }

    /// The new key material is listed a moment later: the emulator rotates in the background
    /// (measured).
    #[tracing::instrument(skip(self))]
    pub async fn rotate_now(&self, id: &str) -> R<KeyId> {
        let work = async {
            let id = self.customer(id).await?;
            self.store.rotate(&id).await?;
            Ok(KeyId { id })
        };
        work.await.map_err(KmsError::worded)
    }

    #[tracing::instrument(skip(self))]
    pub async fn schedule_deletion(&self, id: &str, days: i64) -> R<Deletion> {
        let work = async {
            let id = self.customer(id).await?;
            let deletion_date = self.store.schedule_deletion(&id, days).await?;
            Ok(Deletion { id, deletion_date })
        };
        work.await.map_err(KmsError::worded)
    }

    /// A key whose deletion is cancelled comes back disabled, on AWS and in the emulator
    /// (measured).
    #[tracing::instrument(skip(self))]
    pub async fn cancel_deletion(&self, id: &str) -> R<KeyId> {
        let work = async {
            let id = self.customer(id).await?;
            self.store.cancel_deletion(&id).await?;
            Ok(KeyId { id })
        };
        work.await.map_err(KmsError::worded)
    }
}
