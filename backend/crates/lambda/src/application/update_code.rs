use super::LambdaUseCases;
use crate::{
    domain::{Code, FunctionSummary},
    error::LambdaError,
};

impl LambdaUseCases {
    #[tracing::instrument(skip(self, code))]
    pub async fn update_code(
        &self,
        name: &str,
        code: Code,
    ) -> Result<FunctionSummary, LambdaError> {
        let current = self.store.function(name).await?.summary;
        let runtime = current.runtime.as_deref().unwrap_or_default();
        let handler = current.handler.as_deref().unwrap_or_default();
        self.check_code(&code, runtime, handler).await?;
        self.store.update_code(name, code).await
    }
}
