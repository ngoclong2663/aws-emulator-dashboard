use async_trait::async_trait;

use crate::{
    domain::{
        Alias, Context, Grant, KeyMetadata, Reported, Rotation, RotationStatus, Service, Tag,
    },
    error::KmsError,
};

type R<T> = Result<T, KmsError>;

/// What the module needs from KMS, and from the services that report keys. Lists are unsorted.
#[async_trait]
pub trait KeyStore: Send + Sync + 'static {
    async fn key_ids(&self) -> R<Vec<String>>;
    /// Of one key, or of every key.
    async fn aliases(&self, key_id: Option<&str>) -> R<Vec<Alias>>;
    /// From an ID, ARN or alias. None: KMS answered without metadata.
    async fn describe(&self, id: &str) -> R<Option<KeyMetadata>>;
    /// None when it can't be read.
    async fn rotation_status(&self, key_id: &str) -> Option<RotationStatus>;
    /// None when it can't be read.
    async fn policy(&self, key_id: &str) -> Option<String>;
    /// Empty when they can't be read (the same for grants and tags).
    async fn rotations(&self, key_id: &str) -> Vec<Rotation>;
    async fn grants(&self, key_id: &str) -> Vec<Grant>;
    async fn tags(&self, key_id: &str) -> Vec<Tag>;
    /// The ciphertext and the key's ARN.
    async fn encrypt(&self, key: &str, plaintext: &[u8], context: &Context)
    -> R<(Vec<u8>, String)>;
    /// The plain text and the key's ARN.
    async fn decrypt(&self, ciphertext: &[u8], context: &Context) -> R<(Vec<u8>, String)>;
    /// The plain key, the encrypted key and the key's ARN.
    async fn data_key(
        &self,
        key: &str,
        spec: &str,
        context: &Context,
    ) -> R<(Vec<u8>, Vec<u8>, String)>;
    async fn set_enabled(&self, key_id: &str, enabled: bool) -> R<()>;
    async fn set_rotation(&self, key_id: &str, enabled: bool, period_days: Option<i64>) -> R<()>;
    async fn rotate(&self, key_id: &str) -> R<()>;
    /// The deletion date.
    async fn schedule_deletion(&self, key_id: &str, days: i64) -> R<Option<String>>;
    async fn cancel_deletion(&self, key_id: &str) -> R<()>;
    /// A service's encrypted resources, with the key each reports.
    async fn reported(&self, service: Service) -> R<Vec<Reported>>;
}
