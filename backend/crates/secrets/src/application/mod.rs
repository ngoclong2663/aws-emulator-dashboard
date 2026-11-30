//! Secrets Manager use cases: one per file, all methods on [`SecretsUseCases`].

use std::sync::Arc;

use crate::ports::out::SecretStore;

mod create_secret;
mod delete_secret;
mod get_secret;
mod get_value;
mod list_secrets;
mod list_versions;
mod put_value;
mod random_password;
mod restore_secret;
mod update_secret;

#[derive(Clone)]
pub struct SecretsUseCases {
    store: Arc<dyn SecretStore>,
}

impl SecretsUseCases {
    pub fn new(store: Arc<dyn SecretStore>) -> Self {
        Self { store }
    }
}
