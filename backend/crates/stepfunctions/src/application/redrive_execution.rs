use super::{R, StepFunctionsUseCases};
use crate::error::states;

impl StepFunctionsUseCases {
    /// Runs a failed execution again from the state that failed.
    #[tracing::instrument(skip(self))]
    pub async fn redrive_execution(&self, arn: &str) -> R<()> {
        self.store.redrive(arn).await.map_err(states)
    }
}
