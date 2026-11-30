use async_trait::async_trait;

use crate::{
    domain::{Parameter, ParameterValue, ParameterVersion, PutParameter, Tag},
    error::SsmError,
};

/// Which parameters to describe.
#[derive(Debug, Clone)]
pub enum Selection {
    All,
    Named(String),
    Path { path: String, recursive: bool },
}

/// What the module needs from a parameter store.
#[async_trait]
pub trait ParameterStore: Send + Sync + 'static {
    async fn describe(&self, selection: Selection) -> Result<Vec<Parameter>, SsmError>;
    async fn tags(&self, name: &str) -> Result<Vec<Tag>, SsmError>;
    /// Returns the new version.
    async fn put(&self, parameter: PutParameter) -> Result<i64, SsmError>;
    async fn delete(&self, name: &str) -> Result<(), SsmError>;
    /// DeleteParameters, 10 per call. Returns the number deleted and the names that weren't found.
    async fn delete_many(&self, names: &[String]) -> Result<(u64, Vec<String>), SsmError>;
    /// `name` may carry a `:version` or `:label` selector.
    async fn value(&self, name: &str, decrypt: bool) -> Result<ParameterValue, SsmError>;
    async fn history(&self, name: &str) -> Result<Vec<ParameterVersion>, SsmError>;
    /// Returns the labels AWS rejected.
    async fn label(
        &self,
        name: &str,
        version: i64,
        labels: &[String],
    ) -> Result<Vec<String>, SsmError>;
    /// Every (name, decrypted value) under a path.
    async fn values_by_path(&self, path: &str) -> Result<Vec<(String, String)>, SsmError>;
}
