//! KMS use cases, all methods on [`KmsUseCases`].

use std::sync::Arc;

use crate::{domain::KeyMetadata, error::KmsError, ports::out::KeyStore};

mod change_key;
mod crypto;
mod get_key;
mod key_users;
mod list_keys;

#[derive(Clone)]
pub struct KmsUseCases {
    store: Arc<dyn KeyStore>,
}

impl KmsUseCases {
    pub fn new(store: Arc<dyn KeyStore>) -> Self {
        Self { store }
    }

    /// The key's metadata, from an ID, ARN or alias.
    async fn describe(&self, id: &str) -> Result<KeyMetadata, KmsError> {
        self.store.describe(id).await?.ok_or(KmsError::KeyNotFound)
    }
}
