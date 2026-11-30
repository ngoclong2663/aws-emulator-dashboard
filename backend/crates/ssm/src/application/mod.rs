//! Parameter Store use cases: one per file, all methods on [`SsmUseCases`].

use std::sync::Arc;

use crate::{
    domain::Parameter,
    error::SsmError,
    ports::out::{ParameterStore, Selection},
};

mod create_parameter;
mod delete_parameter;
mod delete_parameters;
mod export_parameters;
mod get_history;
mod get_parameter;
mod get_value;
mod label_version;
mod list_parameters;
mod update_parameter;

#[derive(Clone)]
pub struct SsmUseCases {
    store: Arc<dyn ParameterStore>,
}

impl SsmUseCases {
    pub fn new(store: Arc<dyn ParameterStore>) -> Self {
        Self { store }
    }

    async fn describe_one(&self, name: &str) -> Result<Parameter, SsmError> {
        self.store
            .describe(Selection::Named(name.to_owned()))
            .await?
            .into_iter()
            .next()
            .ok_or(SsmError::NotFound)
    }
}
