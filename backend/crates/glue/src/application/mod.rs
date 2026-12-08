//! Glue Data Catalog use cases, all methods on [`GlueUseCases`].

use std::sync::Arc;

use crate::{
    error::AuditError,
    ports::out::{CatalogStore, FileStore},
};

mod catalog;

type R<T> = Result<T, AuditError>;

#[derive(Clone)]
pub struct GlueUseCases {
    pub(crate) catalog: Arc<dyn CatalogStore>,
    pub(crate) files: Arc<dyn FileStore>,
}

impl GlueUseCases {
    pub fn new(catalog: Arc<dyn CatalogStore>, files: Arc<dyn FileStore>) -> Self {
        Self { catalog, files }
    }

    /// The catalog port, for Athena's use cases.
    pub fn catalog_store(&self) -> Arc<dyn CatalogStore> {
        self.catalog.clone()
    }

    /// The S3 port, for Athena's use cases.
    pub fn file_store(&self) -> Arc<dyn FileStore> {
        self.files.clone()
    }
}
