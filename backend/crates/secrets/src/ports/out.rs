use async_trait::async_trait;

use crate::{
    domain::{Deletion, NewSecret, Secret, SecretValue, SecretVersion, Tag},
    error::SecretsError,
};

/// What the module needs from a secret store. `id` is a name or an ARN.
#[async_trait]
pub trait SecretStore: Send + Sync + 'static {
    async fn list(&self, include_deleted: bool) -> Result<Vec<Secret>, SecretsError>;
    async fn describe(&self, id: &str) -> Result<Secret, SecretsError>;
    /// Returns (name, ARN).
    async fn create(&self, secret: NewSecret) -> Result<(String, String), SecretsError>;
    async fn set_description(&self, id: &str, description: &str) -> Result<(), SecretsError>;
    async fn tag(&self, id: &str, tags: &[Tag]) -> Result<(), SecretsError>;
    async fn untag(&self, id: &str, keys: &[String]) -> Result<(), SecretsError>;
    /// Returns the date the secret is (or was) deleted, in milliseconds.
    async fn delete(&self, id: &str, deletion: Deletion) -> Result<Option<i64>, SecretsError>;
    async fn restore(&self, id: &str) -> Result<(), SecretsError>;
    async fn value(&self, id: &str, stage: &str) -> Result<SecretValue, SecretsError>;
    /// Returns (version ID, stages).
    async fn put_value(
        &self,
        id: &str,
        value: String,
    ) -> Result<(String, Vec<String>), SecretsError>;
    async fn versions(&self, id: &str) -> Result<Vec<SecretVersion>, SecretsError>;
    async fn random_password(
        &self,
        length: i64,
        exclude_punctuation: bool,
    ) -> Result<String, SecretsError>;
}
