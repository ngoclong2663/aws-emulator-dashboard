use super::LambdaUseCases;
use crate::{
    domain::{FunctionSummary, SourceTrigger},
    error::LambdaError,
};

impl LambdaUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_functions(&self) -> Result<Vec<FunctionSummary>, LambdaError> {
        let mut all = self.store.functions().await?;
        all.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(all)
    }

    /// The functions a queue or a stream triggers.
    #[tracing::instrument(skip(self))]
    pub async fn list_source_triggers(
        &self,
        source_arn: &str,
    ) -> Result<Vec<SourceTrigger>, LambdaError> {
        let mappings = self.store.mappings(None, Some(source_arn)).await?;
        let mut all: Vec<SourceTrigger> = mappings
            .into_iter()
            .map(|m| SourceTrigger {
                function_name: m
                    .function_arn
                    .as_deref()
                    .and_then(|a| a.rsplit(':').next())
                    .unwrap_or_default()
                    .to_owned(),
                uuid: m.uuid,
                state: m.state,
                batch_size: m.batch_size,
            })
            .collect();
        all.sort_by(|a, b| {
            a.function_name
                .cmp(&b.function_name)
                .then(a.uuid.cmp(&b.uuid))
        });
        Ok(all)
    }
}
