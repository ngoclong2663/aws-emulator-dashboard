//! Athena use cases, all methods on [`AthenaUseCases`].

use std::sync::Arc;

use glue::GlueUseCases;

use crate::{error::AuditError, ports::out::QueryStore};

mod queries;
mod saved;
mod workgroups;

type R<T> = Result<T, AuditError>;

#[derive(Clone)]
pub struct AthenaUseCases {
    athena: Arc<dyn QueryStore>,
    /// The catalog and S3, through Glue's use cases.
    glue: GlueUseCases,
}

impl AthenaUseCases {
    pub fn new(athena: Arc<dyn QueryStore>, glue: GlueUseCases) -> Self {
        Self { athena, glue }
    }
}
