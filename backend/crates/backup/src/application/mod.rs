//! AWS Backup use cases, all methods on [`BackupUseCases`].

use std::sync::Arc;

use crate::{
    error::AuditError,
    ports::out::{AccountStore, BackupStore, ResourceReader, RoleReader},
};

mod jobs;
mod plans;
mod resources;
mod vaults;

type R<T> = Result<T, AuditError>;

#[derive(Clone)]
pub struct BackupUseCases {
    backup: Arc<dyn BackupStore>,
    roles: Arc<dyn RoleReader>,
    resources: Arc<dyn ResourceReader>,
    account: Arc<dyn AccountStore>,
    region: String,
}

impl BackupUseCases {
    pub fn new(
        backup: Arc<dyn BackupStore>,
        roles: Arc<dyn RoleReader>,
        resources: Arc<dyn ResourceReader>,
        account: Arc<dyn AccountStore>,
        region: String,
    ) -> Self {
        Self {
            backup,
            roles,
            resources,
            account,
            region,
        }
    }
}
