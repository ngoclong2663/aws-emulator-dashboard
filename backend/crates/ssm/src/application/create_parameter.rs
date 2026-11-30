use super::SsmUseCases;
use crate::{
    domain::{PutParameter, rules},
    error::SsmError,
};

impl SsmUseCases {
    #[tracing::instrument(skip_all)]
    pub async fn create_parameter(&self, parameter: PutParameter) -> Result<i64, SsmError> {
        rules::validate_name(&parameter.name).map_err(|m| SsmError::field("name", m))?;
        rules::validate_tags(&parameter.tags).map_err(|m| SsmError::field("tags", m))?;
        self.store.put(parameter).await
    }
}
